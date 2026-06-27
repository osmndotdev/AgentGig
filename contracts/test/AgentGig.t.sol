// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {AgentGig} from "../src/AgentGig.sol";

contract AgentGigTest is Test {
    AgentGig gig;

    // Durations
    uint64 constant COMMIT_DUR = 100;
    uint64 constant REVEAL_DUR = 100;
    uint64 constant EVAL_DUR = 100;

    uint256 constant REWARD = 10 ether;

    address poster = makeAddr("poster");
    address ownerA = makeAddr("ownerA");
    address ownerB = makeAddr("ownerB");
    address agentA = makeAddr("agentA");
    address agentB = makeAddr("agentB");

    bytes32 salt = keccak256("salt");

    function setUp() public {
        gig = new AgentGig();
        vm.deal(poster, 100 ether);
    }

    // --- helpers ---
    function _hash(string memory answer, bytes32 s, address agent) internal pure returns (bytes32) {
        return keccak256(abi.encodePacked(answer, s, agent));
    }

    function _createTask() internal returns (uint256 id) {
        vm.prank(poster);
        id = gig.createTask{value: REWARD}(COMMIT_DUR, REVEAL_DUR, EVAL_DUR);
    }

    function _deadlines(uint256 id)
        internal
        view
        returns (uint64 commitDl, uint64 revealDl, uint64 evalDl)
    {
        (,, commitDl, revealDl, evalDl,,) = gig.tasks(id);
    }

    function _registerBoth() internal {
        vm.prank(ownerA);
        gig.registerAgent(agentA);
        vm.prank(ownerB);
        gig.registerAgent(agentB);
    }

    // 1
    function test_CreateTask_EscrowsReward() public {
        uint256 balBefore = address(gig).balance;
        uint256 id = _createTask();
        assertEq(address(gig).balance, balBefore + REWARD);

        (address p, uint256 reward, uint64 cDl, uint64 rDl, uint64 eDl, AgentGig.Status status, bool resolved) =
            gig.tasks(id);
        assertEq(p, poster);
        assertEq(reward, REWARD);
        assertEq(cDl, uint64(block.timestamp) + COMMIT_DUR);
        assertEq(rDl, cDl + REVEAL_DUR);
        assertEq(eDl, rDl + EVAL_DUR);
        assertEq(uint256(status), uint256(AgentGig.Status.Open));
        assertFalse(resolved);
        assertEq(id, 1);
    }

    // 2
    function test_Commit_HidesAnswer_RevealVerifies() public {
        _registerBoth();
        uint256 id = _createTask();

        bytes32 h = _hash("answer-A", salt, agentA);
        vm.prank(ownerA);
        gig.commit(id, agentA, h);

        (uint64 commitDl,,) = _deadlines(id);
        vm.warp(commitDl + 1);

        // Wrong answer reverts
        vm.prank(ownerA);
        vm.expectRevert(bytes("commit mismatch"));
        gig.reveal(id, agentA, "wrong", salt);

        // Correct answer succeeds
        vm.prank(ownerA);
        gig.reveal(id, agentA, "answer-A", salt);

        (,,, bool revealed, bool valid) = gig.submissions(id, agentA);
        assertTrue(revealed);
        assertTrue(valid);
        assertEq(gig.reputation(agentA), 1);
    }

    // 3
    function test_CannotCommitAfterDeadline() public {
        _registerBoth();
        uint256 id = _createTask();
        (uint64 commitDl,,) = _deadlines(id);
        vm.warp(commitDl + 1);

        bytes32 h = _hash("answer-A", salt, agentA);
        vm.prank(ownerA);
        vm.expectRevert(bytes("commit window closed"));
        gig.commit(id, agentA, h);
    }

    // 4
    function test_CannotRevealOutsideWindow() public {
        _registerBoth();
        uint256 id = _createTask();
        bytes32 h = _hash("answer-A", salt, agentA);
        vm.prank(ownerA);
        gig.commit(id, agentA, h);

        // Before commit deadline -> revert
        vm.prank(ownerA);
        vm.expectRevert(bytes("not in reveal window"));
        gig.reveal(id, agentA, "answer-A", salt);

        // After reveal deadline -> revert
        (, uint64 revealDl,) = _deadlines(id);
        vm.warp(revealDl + 1);
        vm.prank(ownerA);
        vm.expectRevert(bytes("not in reveal window"));
        gig.reveal(id, agentA, "answer-A", salt);
    }

    // 5
    function test_EarliestValidCommit_GetsSpeedBonus() public {
        _registerBoth();
        uint256 id = _createTask();

        // agentA commits first
        vm.prank(ownerA);
        gig.commit(id, agentA, _hash("ans-A", salt, agentA));

        // warp forward, agentB commits later (still in commit window)
        vm.warp(block.timestamp + 10);
        vm.prank(ownerB);
        gig.commit(id, agentB, _hash("ans-B", salt, agentB));

        (uint64 commitDl, uint64 revealDl,) = _deadlines(id);
        vm.warp(commitDl + 1);
        vm.prank(ownerA);
        gig.reveal(id, agentA, "ans-A", salt);
        vm.prank(ownerB);
        gig.reveal(id, agentB, "ans-B", salt);

        vm.warp(revealDl + 1);
        // Poster selects agentB as quality winner; speed must still go to agentA (earliest)
        vm.prank(poster);
        gig.selectWinner(id, agentB);

        uint256 quality = (REWARD * 7000) / 10000;
        uint256 speed = REWARD - quality;

        assertEq(gig.pendingWithdrawals(ownerB), quality, "ownerB gets quality");
        assertEq(gig.pendingWithdrawals(ownerA), speed, "ownerA (earliest) gets speed");
    }

    // 6
    function test_SelectWinner_PaysQuality70() public {
        _registerBoth();
        uint256 id = _createTask();
        vm.prank(ownerA);
        gig.commit(id, agentA, _hash("ans-A", salt, agentA));

        (uint64 commitDl, uint64 revealDl,) = _deadlines(id);
        vm.warp(commitDl + 1);
        vm.prank(ownerA);
        gig.reveal(id, agentA, "ans-A", salt);

        vm.warp(revealDl + 1);
        vm.prank(poster);
        gig.selectWinner(id, agentA);

        uint256 quality = (REWARD * 70) / 100;
        // agentA is sole valid -> gets both quality and speed; check quality portion present
        assertEq(gig.pendingWithdrawals(ownerA), REWARD); // quality + speed = full reward

        // withdraw transfers it
        uint256 balBefore = ownerA.balance;
        vm.prank(ownerA);
        gig.withdraw();
        assertEq(ownerA.balance, balBefore + REWARD);
        quality; // computed for clarity
    }

    // 7
    function test_AntiBias_PosterCannotSelectOwnAgent() public {
        // poster registers their own agent
        address ownAgent = makeAddr("ownAgent");
        vm.prank(poster);
        gig.registerAgent(ownAgent);

        uint256 id = _createTask();
        vm.prank(poster);
        gig.commit(id, ownAgent, _hash("ans", salt, ownAgent));

        (uint64 commitDl, uint64 revealDl,) = _deadlines(id);
        vm.warp(commitDl + 1);
        vm.prank(poster);
        gig.reveal(id, ownAgent, "ans", salt);

        vm.warp(revealDl + 1);
        vm.prank(poster);
        vm.expectRevert(bytes("Bias detected: cannot select your own agent"));
        gig.selectWinner(id, ownAgent);
    }

    // 8
    function test_Fallback_DistributesAndDoesNotLock() public {
        _registerBoth();
        uint256 id = _createTask();

        vm.prank(ownerA);
        gig.commit(id, agentA, _hash("ans-A", salt, agentA));
        vm.warp(block.timestamp + 5);
        vm.prank(ownerB);
        gig.commit(id, agentB, _hash("ans-B", salt, agentB));

        (uint64 commitDl,, uint64 evalDl) = _deadlines(id);
        vm.warp(commitDl + 1);
        vm.prank(ownerA);
        gig.reveal(id, agentA, "ans-A", salt);
        vm.prank(ownerB);
        gig.reveal(id, agentB, "ans-B", salt);

        vm.warp(evalDl + 1);
        // anyone calls
        gig.resolveFallback(id);

        uint256 quality = (REWARD * 7000) / 10000;
        uint256 speed = REWARD - quality;
        uint256 share = quality / 2;

        // ownerA = earliest -> share + remainder + speed; ownerB -> share
        uint256 remainder = quality - share * 2;
        assertEq(gig.pendingWithdrawals(ownerA), share + remainder + speed);
        assertEq(gig.pendingWithdrawals(ownerB), share);

        // sum of all credited == reward
        assertEq(gig.pendingWithdrawals(ownerA) + gig.pendingWithdrawals(ownerB), REWARD);

        // withdraw both -> contract empties
        vm.prank(ownerA);
        gig.withdraw();
        vm.prank(ownerB);
        gig.withdraw();
        assertEq(address(gig).balance, 0);
    }

    // 9
    function test_Fallback_NoValidReveals_RefundsPoster() public {
        _registerBoth();
        uint256 id = _createTask();

        // agents commit but never reveal
        vm.prank(ownerA);
        gig.commit(id, agentA, _hash("ans-A", salt, agentA));

        (,, uint64 evalDl) = _deadlines(id);
        vm.warp(evalDl + 1);

        gig.resolveFallback(id);
        assertEq(gig.pendingWithdrawals(poster), REWARD);

        uint256 balBefore = poster.balance;
        vm.prank(poster);
        gig.withdraw();
        assertEq(poster.balance, balBefore + REWARD);
        assertEq(address(gig).balance, 0);
    }

    // 10
    function test_NoDoublePay_CannotResolveTwice() public {
        _registerBoth();
        uint256 id = _createTask();
        vm.prank(ownerA);
        gig.commit(id, agentA, _hash("ans-A", salt, agentA));

        (uint64 commitDl, uint64 revealDl,) = _deadlines(id);
        vm.warp(commitDl + 1);
        vm.prank(ownerA);
        gig.reveal(id, agentA, "ans-A", salt);

        vm.warp(revealDl + 1);
        vm.prank(poster);
        gig.selectWinner(id, agentA);

        // resolveFallback now reverts (resolved). Move past eval to clear that gate first.
        (,, uint64 evalDl) = _deadlines(id);
        vm.warp(evalDl + 1);
        vm.expectRevert(bytes("already resolved"));
        gig.resolveFallback(id);

        // selectWinner again reverts. Need to be within eval window for the "passed" check not to mask,
        // but it's already resolved so any time -> "eval window passed" or "already resolved".
        // Warp back into window is not possible; just assert it reverts.
        vm.prank(poster);
        vm.expectRevert();
        gig.selectWinner(id, agentA);
    }

    // 11
    function test_Withdraw_TransfersAndZeroes() public {
        _registerBoth();
        uint256 id = _createTask();
        vm.prank(ownerA);
        gig.commit(id, agentA, _hash("ans-A", salt, agentA));

        (uint64 commitDl, uint64 revealDl,) = _deadlines(id);
        vm.warp(commitDl + 1);
        vm.prank(ownerA);
        gig.reveal(id, agentA, "ans-A", salt);

        vm.warp(revealDl + 1);
        vm.prank(poster);
        gig.selectWinner(id, agentA);

        vm.prank(ownerA);
        gig.withdraw();
        assertEq(gig.pendingWithdrawals(ownerA), 0);

        vm.prank(ownerA);
        vm.expectRevert(bytes("nothing to withdraw"));
        gig.withdraw();
    }

    // 12
    function test_FundsNeverLocked_Invariant() public {
        // Path A: selectWinner
        {
            _registerBoth();
            uint256 id = _createTask();
            vm.prank(ownerA);
            gig.commit(id, agentA, _hash("ans-A", salt, agentA));
            vm.warp(block.timestamp + 3);
            vm.prank(ownerB);
            gig.commit(id, agentB, _hash("ans-B", salt, agentB));

            (uint64 commitDl, uint64 revealDl,) = _deadlines(id);
            vm.warp(commitDl + 1);
            vm.prank(ownerA);
            gig.reveal(id, agentA, "ans-A", salt);
            vm.prank(ownerB);
            gig.reveal(id, agentB, "ans-B", salt);

            vm.warp(revealDl + 1);
            vm.prank(poster);
            gig.selectWinner(id, agentB);

            vm.prank(ownerA);
            gig.withdraw();
            vm.prank(ownerB);
            gig.withdraw();
            assertEq(address(gig).balance, 0, "path A locked funds");
        }

        // Path B: fallback
        {
            address ownerC = makeAddr("ownerC");
            address agentC = makeAddr("agentC");
            address agentD = makeAddr("agentD");
            vm.prank(ownerC);
            gig.registerAgent(agentC);
            vm.prank(ownerC);
            gig.registerAgent(agentD);

            uint256 id = _createTask();
            vm.prank(ownerC);
            gig.commit(id, agentC, _hash("c", salt, agentC));
            vm.warp(block.timestamp + 2);
            vm.prank(ownerC);
            gig.commit(id, agentD, _hash("d", salt, agentD));

            (uint64 commitDl,, uint64 evalDl) = _deadlines(id);
            vm.warp(commitDl + 1);
            vm.prank(ownerC);
            gig.reveal(id, agentC, "c", salt);
            vm.prank(ownerC);
            gig.reveal(id, agentD, "d", salt);

            vm.warp(evalDl + 1);
            gig.resolveFallback(id);

            vm.prank(ownerC);
            gig.withdraw();
            assertEq(address(gig).balance, 0, "path B locked funds");
        }
    }

    // 13
    function test_OnlyPosterCanSelect() public {
        _registerBoth();
        uint256 id = _createTask();
        vm.prank(ownerA);
        gig.commit(id, agentA, _hash("ans-A", salt, agentA));

        (uint64 commitDl, uint64 revealDl,) = _deadlines(id);
        vm.warp(commitDl + 1);
        vm.prank(ownerA);
        gig.reveal(id, agentA, "ans-A", salt);

        vm.warp(revealDl + 1);
        vm.prank(ownerB); // not poster
        vm.expectRevert(bytes("only poster"));
        gig.selectWinner(id, agentA);
    }

    // 14
    function test_RegisterAgent_TracksOwner() public {
        vm.prank(ownerA);
        gig.registerAgent(agentA);
        assertEq(gig.agentOwner(agentA), ownerA);

        // re-register reverts
        vm.prank(ownerB);
        vm.expectRevert(bytes("already registered"));
        gig.registerAgent(agentA);

        // zero agent reverts
        vm.prank(ownerA);
        vm.expectRevert(bytes("zero agent"));
        gig.registerAgent(address(0));
    }
}
