# Enhanced Minecraft Bot with Villager-like Behavior

This bot now simulates realistic villager behavior in Minecraft, making it appear more natural and less detectable as a bot.

## New Villager Features

### 🏃 **Realistic Movement**
- **Path-based wandering**: Creates planned paths instead of random teleportation
- **Smooth walking**: Moves continuously toward destinations with proper rotation
- **Natural speed**: Configurable movement speeds for different activities

### 🏠 **Daily Routines**
- **Wandering**: Random exploration around spawn area
- **Working**: Travels to "workstations" and performs work-like activities
- **Sleeping**: Returns home at night and rests
- **Fleeing**: Occasionally runs away from perceived danger

### ❤️ **Survival Mechanics**
- **Hunger system**: Simulates hunger that decreases over time
- **Health management**: Loses health when starving, regains when eating
- **Self-preservation**: "Eats" occasionally to maintain health

### ⚙️ **Configurable Behavior**

Update your `config.json`:

```json
{
  "afk": {
    "enabled": true,
    "villagerMode": true,
    "behaviorUpdateInterval": 100,
    "survivalCheckInterval": 10000,
    "activityChangeMinTime": 30000,
    "activityChangeMaxTime": 90000,
    "wanderPathSteps": 10,
    "workDistance": 20,
    "fleeSpeed": 0.2,
    "normalSpeed": 0.1
  }
}
```

### 📊 **Configuration Options**

- `behaviorUpdateInterval`: How often the bot updates movement (ms)
- `survivalCheckInterval`: How often hunger/health is checked (ms)
- `activityChangeMinTime/MaxTime`: Time between activity changes (ms)
- `wanderPathSteps`: Number of waypoints in wander paths
- `workDistance`: How far the "workstation" is from home
- `fleeSpeed`: Speed when running from danger
- `normalSpeed`: Normal walking speed

## Behavior States

### 🌅 **Wandering** (Default)
- Creates random paths around the spawn area
- Walks between waypoints with natural pauses
- Looks around occasionally

### 🔨 **Working**
- Travels to a "workstation" location
- Performs work-like activities (looking around, small movements)
- Stays at workstation for extended periods

### 🌙 **Sleeping** (Night time)
- Returns to home position
- Stands still with occasional small shifts
- Reduced activity during "night"

### 🏃 **Fleeing** (Rare)
- Runs away in random directions
- Increased speed for short periods
- Simulates avoiding danger

## Console Output

The bot will show:
- `[✓] Villager-like AFK behavior enabled`
- `[i] Villager switched to: [activity]`
- `[i] Villager health: X/20`
- `[i] Villager ate something, hunger: X/20`

## Tips for Realism

1. **Start in a village-like area** with buildings
2. **Set workDistance** to match your world layout
3. **Adjust activity times** based on server activity
4. **Monitor health/hunger** in console for balance

## Detection Avoidance

- **No teleportation**: All movement is smooth walking
- **Natural timing**: Activities change at human-like intervals
- **Survival simulation**: Appears to need food/shelter
- **Context-aware**: Different behavior day vs night

The bot now behaves much more like a real Minecraft villager, making it harder to detect as automated!