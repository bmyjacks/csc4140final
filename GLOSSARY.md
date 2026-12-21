# LingBot Game

The player sees the outside world through a glass window in the spaceship cabin.

## Language

**World Source**:
The source of the view outside the spaceship. LingBot supplies a generated world, while time mode supplies a moving test scene with a clock. Both share the same cabin and HUD.
_Avoid_: Cabin mode

**Scene Frame**:
One image from the World Source at a moment in time.

**Cabin Viewpoint**:
The position and direction from which the player looks out of the spaceship. A fixed Cabin Viewpoint stays still relative to the cabin even as the outside world moves.

**Window**:
The glass-covered opening in the cabin through which the player sees the outside world.
_Avoid_: Screen, monitor

**Camera Action**:
A movement through the outside world that guides how the scene develops. A scripted Camera Action follows a preset sequence rather than live player input.

**Heads-Up Display (HUD)**:
The overlay that shows the player's HP, Stamina, and Player Level over the scene.

**Player State**:
The reported HP, Stamina, and Player Level of the player character. It is independent of what appears in a Scene Frame.

**Player Level**:
The player character's progression level.
_Avoid_: Stage

**SFX Prompt**:
A text description of the sound the SFX model should generate.
