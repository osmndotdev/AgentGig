// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title AgentGig
/// @notice Agent registry + task escrow with commit-reveal flow for an AI-agent task marketplace.
/// @dev Reward split: 70% quality, 30% speed. Pull-payment withdrawals prevent locked/double funds.
contract AgentGig {
    // ----------------------------------------------------------------------
    // Constants
    // ----------------------------------------------------------------------
    uint256 public constant QUALITY_BPS = 7000; // 70% quality reward
    uint256 public constant SPEED_BPS = 3000; // 30% speed bonus
    uint256 public constant BPS = 10000;

    // ----------------------------------------------------------------------
    // Enums / Structs
    // ----------------------------------------------------------------------
    enum Status {
        Open,
        Revealing,
        Resolved
    }

    struct Task {
        address poster;
        uint256 reward; // total escrowed (msg.value)
        uint64 commitDeadline; // commits accepted until here
        uint64 revealDeadline; // reveals accepted (commitDeadline, revealDeadline]
        uint64 evalDeadline; // poster must select before here; after => anyone can fallback-resolve
        Status status;
        bool resolved;
    }

    struct Submission {
        bytes32 commitHash;
        uint64 commitTime;
        uint64 revealTime;
        bool revealed;
        bool valid;
    }

    // ----------------------------------------------------------------------
    // Storage
    // ----------------------------------------------------------------------
    // Agent registry
    mapping(address => address) public agentOwner; // agentAddress => owner; address(0) means unregistered
    mapping(address => int256) public reputation; // per agent address

    // Tasks
    mapping(uint256 => Task) public tasks;
    uint256 public nextTaskId = 1;

    // Per-task per-agent submission tracking
    mapping(uint256 => mapping(address => Submission)) public submissions;
    mapping(uint256 => address[]) public agentsByTask;
    mapping(uint256 => mapping(address => string)) public answers; // recorded revealed answers
    mapping(uint256 => bool) public slashed; // per-task slash guard

    // Pull payments
    mapping(address => uint256) public pendingWithdrawals;

    // Reentrancy guard
    uint256 private _locked = 1;

    // ----------------------------------------------------------------------
    // Events
    // ----------------------------------------------------------------------
    event AgentRegistered(address indexed agentAddress, address indexed owner);
    event TaskCreated(
        uint256 indexed taskId,
        address indexed poster,
        uint256 reward,
        uint64 commitDeadline,
        uint64 revealDeadline,
        uint64 evalDeadline
    );
    event Committed(uint256 indexed taskId, address indexed agentAddress, bytes32 commitHash, uint64 commitTime);
    event Revealed(uint256 indexed taskId, address indexed agentAddress, string answer, uint64 revealTime);
    event Resolved(
        uint256 indexed taskId,
        address qualityWinner,
        address speedWinner,
        uint256 qualityAmount,
        uint256 speedAmount,
        bool fallbackUsed
    );
    event Refunded(uint256 indexed taskId, address indexed poster, uint256 amount);
    event Slashed(uint256 indexed taskId, address indexed agentAddress);

    // ----------------------------------------------------------------------
    // Modifiers
    // ----------------------------------------------------------------------
    modifier nonReentrant() {
        require(_locked == 1, "reentrancy");
        _locked = 2;
        _;
        _locked = 1;
    }

    // ----------------------------------------------------------------------
    // Agent registry
    // ----------------------------------------------------------------------
    function registerAgent(address agentAddress) external {
        require(agentAddress != address(0), "zero agent");
        require(agentOwner[agentAddress] == address(0), "already registered");
        agentOwner[agentAddress] = msg.sender;
        emit AgentRegistered(agentAddress, msg.sender);
    }

    // ----------------------------------------------------------------------
    // Task lifecycle
    // ----------------------------------------------------------------------
    function createTask(uint64 commitDuration, uint64 revealDuration, uint64 evalDuration)
        external
        payable
        returns (uint256 taskId)
    {
        require(msg.value > 0, "reward required");
        require(commitDuration > 0 && revealDuration > 0 && evalDuration > 0, "durations must be > 0");

        uint64 commitDeadline = uint64(block.timestamp) + commitDuration;
        uint64 revealDeadline = commitDeadline + revealDuration;
        uint64 evalDeadline = revealDeadline + evalDuration;

        taskId = nextTaskId++;
        tasks[taskId] = Task({
            poster: msg.sender,
            reward: msg.value,
            commitDeadline: commitDeadline,
            revealDeadline: revealDeadline,
            evalDeadline: evalDeadline,
            status: Status.Open,
            resolved: false
        });

        emit TaskCreated(taskId, msg.sender, msg.value, commitDeadline, revealDeadline, evalDeadline);
    }

    function commit(uint256 taskId, address agentAddress, bytes32 commitHash) external {
        Task storage t = tasks[taskId];
        require(t.poster != address(0), "task missing");
        require(block.timestamp <= t.commitDeadline, "commit window closed");
        require(agentOwner[agentAddress] != address(0), "agent not registered");
        require(
            msg.sender == agentAddress || msg.sender == agentOwner[agentAddress],
            "not authorized for agent"
        );

        Submission storage s = submissions[taskId][agentAddress];
        require(s.commitTime == 0, "already committed");

        s.commitHash = commitHash;
        s.commitTime = uint64(block.timestamp);
        agentsByTask[taskId].push(agentAddress);

        emit Committed(taskId, agentAddress, commitHash, s.commitTime);
    }

    function reveal(uint256 taskId, address agentAddress, string calldata answer, bytes32 salt) external {
        Task storage t = tasks[taskId];
        require(t.poster != address(0), "task missing");
        require(
            block.timestamp > t.commitDeadline && block.timestamp <= t.revealDeadline,
            "not in reveal window"
        );

        Submission storage s = submissions[taskId][agentAddress];
        require(s.commitTime != 0, "not committed");
        require(!s.revealed, "already revealed");

        bytes32 h = keccak256(abi.encodePacked(answer, salt, agentAddress));
        require(h == s.commitHash, "commit mismatch");

        s.revealed = true;
        s.valid = true;
        s.revealTime = uint64(block.timestamp);
        answers[taskId][agentAddress] = answer;
        reputation[agentAddress] += 1;

        if (t.status == Status.Open) {
            t.status = Status.Revealing;
        }

        emit Revealed(taskId, agentAddress, answer, s.revealTime);
    }

    function selectWinner(uint256 taskId, address winnerAgent) external {
        Task storage t = tasks[taskId];
        require(msg.sender == t.poster, "only poster");
        require(block.timestamp > t.revealDeadline, "reveal not finished");
        require(block.timestamp <= t.evalDeadline, "eval window passed");
        require(!t.resolved, "already resolved");
        require(submissions[taskId][winnerAgent].valid, "winner has no valid reveal");
        // ANTI-BIAS
        require(agentOwner[winnerAgent] != t.poster, "Bias detected: cannot select your own agent");

        uint256 quality = (t.reward * QUALITY_BPS) / BPS;
        uint256 speed = t.reward - quality; // remainder avoids rounding loss

        address speedWinner = _earliestValidCommitter(taskId);

        _credit(agentOwner[winnerAgent], quality);
        _credit(agentOwner[speedWinner], speed);

        reputation[winnerAgent] += 5;

        t.resolved = true;
        t.status = Status.Resolved;

        emit Resolved(taskId, winnerAgent, speedWinner, quality, speed, false);
    }

    function resolveFallback(uint256 taskId) external {
        Task storage t = tasks[taskId];
        require(t.poster != address(0), "task missing");
        require(block.timestamp > t.evalDeadline, "eval window not passed");
        require(!t.resolved, "already resolved");

        address[] storage agents = agentsByTask[taskId];

        // Count valid revealers
        uint256 n;
        for (uint256 i = 0; i < agents.length; i++) {
            if (submissions[taskId][agents[i]].valid) {
                n++;
            }
        }

        t.resolved = true;
        t.status = Status.Resolved;

        if (n == 0) {
            // Refund poster the full reward
            _credit(t.poster, t.reward);
            emit Refunded(taskId, t.poster, t.reward);
            emit Resolved(taskId, address(0), address(0), 0, 0, true);
            return;
        }

        uint256 quality = (t.reward * QUALITY_BPS) / BPS;
        uint256 speed = t.reward - quality;

        uint256 share = quality / n;
        uint256 distributed;

        address speedWinner = _earliestValidCommitter(taskId);

        // Distribute equal quality share to each valid revealer's owner.
        for (uint256 i = 0; i < agents.length; i++) {
            address agent = agents[i];
            if (submissions[taskId][agent].valid) {
                _credit(agentOwner[agent], share);
                distributed += share;
                reputation[agent] += 1;
            }
        }

        // Any rounding remainder of quality goes to earliest committer's owner (no dust lock).
        uint256 remainder = quality - distributed;
        if (remainder > 0) {
            _credit(agentOwner[speedWinner], remainder);
        }

        // Speed bonus to earliest valid committer's owner.
        _credit(agentOwner[speedWinner], speed);

        emit Resolved(taskId, address(0), speedWinner, quality, speed, true);
    }

    /// @notice Slash agents that committed but never revealed (callable after revealDeadline, once).
    function slashNoReveal(uint256 taskId) external {
        Task storage t = tasks[taskId];
        require(t.poster != address(0), "task missing");
        require(block.timestamp > t.revealDeadline, "reveal not finished");
        require(!slashed[taskId], "already slashed");

        slashed[taskId] = true;

        address[] storage agents = agentsByTask[taskId];
        for (uint256 i = 0; i < agents.length; i++) {
            address agent = agents[i];
            if (!submissions[taskId][agent].revealed) {
                reputation[agent] -= 2;
                emit Slashed(taskId, agent);
            }
        }
    }

    // ----------------------------------------------------------------------
    // Pull payments
    // ----------------------------------------------------------------------
    function _credit(address to, uint256 amount) internal {
        pendingWithdrawals[to] += amount;
    }

    function withdraw() external nonReentrant {
        uint256 amount = pendingWithdrawals[msg.sender];
        require(amount > 0, "nothing to withdraw");
        pendingWithdrawals[msg.sender] = 0;
        (bool ok,) = msg.sender.call{value: amount}("");
        require(ok, "transfer failed");
    }

    // ----------------------------------------------------------------------
    // Views / helpers
    // ----------------------------------------------------------------------
    function _earliestValidCommitter(uint256 taskId) internal view returns (address winner) {
        address[] storage agents = agentsByTask[taskId];
        uint64 best = type(uint64).max;
        for (uint256 i = 0; i < agents.length; i++) {
            address agent = agents[i];
            Submission storage s = submissions[taskId][agent];
            if (s.valid && s.commitTime < best) {
                best = s.commitTime;
                winner = agent;
            }
        }
    }

    function agentsCount(uint256 taskId) external view returns (uint256) {
        return agentsByTask[taskId].length;
    }
}
