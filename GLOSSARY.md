# LingBot Game

The player sees the outside world through glass windows in the spaceship cabin.

## Language

**World Source**:
The source of the scene visible through all spaceship Windows. LingBot supplies a generated world and Time supplies a moving test scene with a clock; the cabin and HUD are independent of the chosen source.
_Avoid_: Cabin mode

**Starting Scene**:
The initial setting for a LingBot journey. It can share a name with a Sector, but the journey continues as the Photo Survey moves between Sectors.

**Scene Frame**:
One image from the World Source at a moment in time.

**Cabin Viewpoint**:
The player's position, yaw and pitch relative to the spaceship. Moving the Cabin Viewpoint changes the view through a Window without moving the viewpoint in the outside world.

**Cabin Movement**:
Walking on the spaceship deck. The player can look up and down while walking in the direction they face, step sideways or back up. Walking stops as soon as the player releases the movement controls.

**Bridge Viewpoint**:
The starting Cabin Viewpoint behind the pilot seat, facing the bridge Window with Alice-01 in view. It is also the return point when the player resets their position.

**Window**:
A glass-covered opening in the cabin through which the player sees the outside world.
_Avoid_: Screen, monitor

**Exterior View**:
The part of the outside world visible through a particular Window from the current Cabin Viewpoint. Each Window centers the same distant scene in its own direction, so a landmark can appear straight ahead through two differently oriented Windows.

**Exterior Light**:
The light cast into the bridge and crew lounge through their Windows, including its color reflected on nearby cabin surfaces. Its color and brightness follow the shared Scene Frame.

**Cabin Interior Reflection**:
The reflection of cabin lights and fittings on the glass of a Window.

**Exterior Pause**:
A player-controlled hold on the displayed Scene Frame and mission clocks during exploration or a Hyperspace Jump. Cabin Movement continues, and resuming brings both Windows back to the live scene.

**Source Field of View**:
The range of directions covered by a Scene Frame. A sightline through a Window can fall outside this range.

**Camera Action**:
A movement through the outside world that guides how the scene develops, independent of Cabin Movement. A scripted Camera Action follows a preset sequence.

**Manual Helm**:
The pilot seat and flight stick on the bridge. While seated, the player uses W/S to move forward or backward and A/D to turn the view left or right. These Camera Actions guide a World Source that supports navigation. The stick displays the input even when steering is local.

**Alice-01**:
The robot companion on the bridge who introduces the Photo Survey, gives reminders on request and announces approaching sector changes.

**Photo Survey**:
A mission spanning three Sectors and two Hyperspace Jumps. The survey fails as soon as a Sector ends without a saved photograph or a Supernova destroys the ship, and succeeds on completing the third Sector with all three photographed.

**Sector**:
One of three numbered visits in a Photo Survey, each to a different destination: Pelagos, Lumen Shoal or Ember Rift.
_Avoid_: Region

**Hyperspace Jump**:
The transition between Sectors, visible through both Windows. The next Sector's countdown starts on arrival.

**Supernova**:
An emergency in the second Sector that requires the player to activate the shields at the Equipment Room console before impact. The Sector countdown pauses until the ship recovers.

**Supernova Impact**:
The moment the Supernova’s shock wave reaches the ship. The crew hears a deep boom and a brief hull rattle whether the shields hold or the ship is destroyed.

**Exploration Journal**:
The player's collection of saved photographs and captions for one Photo Survey. Each photograph belongs to the Sector and viewpoint at the moment of capture.

**Mission Report**:
The final view of the Exploration Journal, showing the Photo Survey outcome and the photographs collected in each Sector.

**Photo Analysis**:
An AI caption automatically requested for each newly saved survey photograph. It describes the scenery visible through a Window, belongs to that photograph in the Exploration Journal and has no effect on Sector credit.

**Heads-Up Display (HUD)**:
The overlay that shows the current Sector, photo objective, countdown, compartment and Exterior View status during the Photo Survey.

**SFX Prompt**:
A text description of the sound the SFX model should generate.
