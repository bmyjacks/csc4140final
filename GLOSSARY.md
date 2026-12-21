# LingBot Game

The player sees the outside world through glass windows in the spaceship cabin.

## Language

**World Source**:
The source of the scene visible through all spaceship Windows. LingBot supplies a generated world and Time supplies a moving test scene with a clock; the cabin and HUD are independent of the chosen source.
_Avoid_: Cabin mode

**Scene Frame**:
One image from the World Source at a moment in time.

**Cabin Viewpoint**:
The player's position and orientation relative to the spaceship, including roll. Moving the Cabin Viewpoint changes the view through a Window without moving the viewpoint in the outside world.

**Cabin Movement**:
The player's free movement inside the spaceship in zero gravity. Turning changes the direction of Thrust while preserving the player's existing motion relative to the ship.

**Thrust**:
The player's acceleration along their own forward, right and up axes, even when upside down.

**Drift**:
The player's continued motion relative to the spaceship after Thrust stops. A collision removes motion into the surface while preserving motion along it.

**Braking**:
The gradual reduction of the player's speed relative to the spaceship, regardless of which way the player faces.

**Bridge Viewpoint**:
The starting Cabin Viewpoint behind the pilot seat, facing the bridge Window. It is also the return point when the player resets their position.

**Window**:
A glass-covered opening in the cabin through which the player sees the outside world.
_Avoid_: Screen, monitor

**Exterior View**:
The part of the outside world visible through a particular Window from the current Cabin Viewpoint. Each Window centers the same distant scene in its own direction, so a landmark can appear straight ahead through two differently oriented Windows.

**Source Field of View**:
The range of directions covered by a Scene Frame. A sightline through a Window can fall outside this range.

**Camera Action**:
A movement through the outside world that guides how the scene develops, independent of Cabin Movement. A scripted Camera Action follows a preset sequence.

**Heads-Up Display (HUD)**:
The overlay that shows the player's HP, Stamina, and Player Level over the scene.

**Player State**:
The reported HP, Stamina, and Player Level of the player character. It is independent of what appears in a Scene Frame.

**Player Level**:
The player character's progression level.
_Avoid_: Stage

**SFX Prompt**:
A text description of the sound the SFX model should generate.
