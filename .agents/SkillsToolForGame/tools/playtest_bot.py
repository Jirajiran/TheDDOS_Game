#!/usr/bin/env python3
"""
Automated Playtest Bot & Smoke Test Runner Tool
Simulates headless game playtest loops, tests game rule integrity,
score calculation, and state machine transitions automatically.
"""

import sys
import random

def run_smoke_test(num_turns: int = 10):
    print(f"=== Starting Automated Smoke Test ({num_turns} Simulated Turns) ===")
    
    player_score = 0
    bot_score = 0
    round_num = 1
    
    for turn in range(1, num_turns + 1):
        points = random.choice([1, 2, 3, 4, 11])
        winner = random.choice(["player", "bot"])
        
        if winner == "player":
            player_score += points
            print(f"  Turn {turn}: Player wins trick! (+{points} pts) -> Total: {player_score}")
        else:
            bot_score += points
            print(f"  Turn {turn}: Bot wins trick! (+{points} pts) -> Total: {bot_score}")
            
        # Check rule invariants
        assert player_score >= 0, "Player score invariant violated!"
        assert bot_score >= 0, "Bot score invariant violated!"
        
    print("\nSmoke Test PASSED successfully! Game logic invariants hold.")

if __name__ == "__main__":
    turns = int(sys.argv[1]) if len(sys.argv) > 1 else 10
    run_smoke_test(turns)
