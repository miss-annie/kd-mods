# KDAnnieMods

Progressive Multi-Stage Restraints & Skills Mod for Kinky Dungeon.

## Features
- **3-Stage Progressive Bondage**: Replaces instant bondage attacks with a multi-turn sequence:
  1. **Apply / Fit**: Drapes restraint loosely (`tightness: 0`, unlocked).
  2. **Tighten / Cinch**: Takes 2–5 turns scaled by restraint size (Small = 2, Med = 3, Large = 4, Complex = 5).
  3. **Lock / Secure**: Secures the padlock or seal.
- **Vulnerability System**: Status ailments (stun, sleep, freeze), bound limbs, low stamina, and arousal reduce channel durations.
- **D&D Level-Aligned Skills**:
  - Bondage Skill vs. Escape Skill with Proficiency Bonus scaling (+2 to +6).
  - d20 Synergistic Cross-Progression transfers 5%–25% XP between disciplines.
  - Anti-abuse provenance tracking: Self-bondage gives only 15% Bondage XP and 10% Escape XP.
- **Counterplay & Movement**: Stepping away pauses the enemy's channel; the fitted restraint remains on your body until actively slipped or removed via the Teleport perk.

## Development & Building

Written in **TypeScript** (`src/`).

```bash
# Compile TypeScript to init.js
npm run build

# Type check without emitting
npm run typecheck

# Build and create loadable KDAnnieMods.zip
npm run mod
```

## Testing in KinkiestDungeon
Link the mod directory into your Kinky Dungeon mods folder:
```bash
ln -s /path/to/KDAnnieMods /path/to/KinkyDungeon/Mods/KDAnnieMods
```
Or import `KDAnnieMods.zip` directly in the in-game Mod Manager.
