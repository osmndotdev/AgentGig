// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {AgentGig} from "../src/AgentGig.sol";

contract Deploy is Script {
    function run() external returns (AgentGig gig) {
        vm.startBroadcast();
        gig = new AgentGig();
        vm.stopBroadcast();
        console.log("AgentGig deployed at:", address(gig));
    }
}
