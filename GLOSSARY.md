# LingBot Game

The player sees the outside world through a glass window in the spaceship cabin.

## Language

**World Source**:
The source of the view outside the spaceship. LingBot supplies a generated world, while time mode supplies a moving test scene with a clock. Both share the same cabin and HUD.
_Avoid_: Cabin mode

**Scene Frame**:
One image from the World Source at a moment in time.

**Cabin Viewpoint**:
The player's position and orientation relative to the spaceship, including roll. Moving the Cabin Viewpoint changes the view through the Window without moving the viewpoint in the outside world.

**Cabin Movement**:
The player's free movement inside the spaceship in zero gravity. Forward, right and up follow the player's orientation, even when the player is upside down.

**Bridge Viewpoint**:
The starting Cabin Viewpoint behind the pilot seat, facing the Window. It is also the return point when the player resets their position.

**Window**:
The glass-covered opening in the cabin through which the player sees the outside world.
_Avoid_: Screen, monitor

**Exterior View**:
The part of the outside world visible through the Window from the current Cabin Viewpoint. The world is treated as distant, so the same direction relative to the ship always shows the same point in a given Scene Frame.

**Source Field of View**:
The range of directions covered by a Scene Frame. A sightline through the Window can fall outside this range.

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
