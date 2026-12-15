# Simulating a motor

## Estimate power for a move

The simulation panel opens below the drawing with **Move & power** selected.
Set **From** and **To** in millimetres and **Travel time** in seconds. Use
**min** to reset the start or **max** to reset the end. Each leaves the
other position alone.

Check the mass in grams and the friction values inherited from the design.
If the design includes a backplane or housing, you must explicitly exclude
it from this analysis. The exclusion applies only to the calculation.

**Calculate power** prepares the winding analysis and calculates the demand
for the move using the motor's saved drive assumptions. Changes in the
separate driver calculator don't affect this estimate.

Choose **Save report** for a standalone HTML report. **Export data** offers
Markdown, time-series data and the inputs needed to reproduce the calculation.

## Compare two views

Right-click a file tab and choose **Split right** to see the same winding
from two angles. Both views share the file and any unsaved edits. Each has
its own camera and simulation selection, so you can keep a top-down view
beside a 3D view.

Drag a tab to the right half of a single editor to create a second group,
or drag it between existing groups. A shaded rectangle shows where the tab
will land. Cancel the drag to leave the layout alone. You can resize both
groups and close one view while keeping the file open in the other.

**File → Close file**, **Save** and the simulation menu act on the focused
group. Each drawing's toolbar shows its design-rule checks and calculation
status.

## Read a force plot

**Run simulations** recalculates thrust over travel and the stack geometry
used by the field view. Turn off **Auto-run on edits** to run it manually.
For imported copper, map the phases and confirm the coil ends first. Editing
inputs clears old results. A calculation that finishes late can't overwrite
results in another design or tab.

- **Force → Thrust vs. position** sweeps the magnet position and calculates
  Lorentz force using the configured commutation. The plot doesn't break down
  assumed friction or summarise stack height.
- **Advanced → Audited DC force** accounts for material coupling at one fixed
  current and magnet offset. A single operating point can't give you a
  holding-force curve over travel or closed-loop holding stiffness.

## Check driver voltage and current

Choose **Open driver calculator** in **Force** or **Driver settings**, or
use **Simulate → Driver calculator…**. The window starts with a copy of the
active motor's winding analysis when available. Otherwise, enter resistance
and inductance by hand.

Reopening the window brings it to the front and keeps your inputs. Only
**Import active motor** replaces them with the current design values.
Calculator edits never change the motor. On wide screens, the inputs and
checks scroll independently. Narrow windows stack them on one page.

### Voltage at speed

**Back-EMF at target speed** compares the usable bus voltage with two values:
the open-circuit line-to-line peak EMF and the voltage needed under load.
A negative margin means the demand exceeds the available voltage.

The calculator also shows line-to-line RMS EMF, the speed ceiling from
back-EMF alone and the voltage-limited speed at the target current. The
loaded checks need the electrical period.

The default estimate is Ke = ⅔ × Kf. If you have a measured phase-to-neutral
peak Ke in V·s/m, enter it instead. For sinusoidal line-to-line RMS
measurements, use Ke = √(2/3) × volts / speed, with speed in m/s.

These checks cover motoring. For braking or back-driving, assess the bus
clamp and the supply's ability to absorb energy separately.

### What the calculator assumes

The model uses constant hot phase resistance and synchronous inductance for
a balanced three-phase star winding. It doesn't support delta windings or
other phase counts. It checks voltage headroom, RL current ripple under PWM,
peak current and approximate phase RMS current. Enter a trace ampacity limit
to compare it with the current estimate.

The calculator doesn't solve geometry or temperature. It doesn't infer
supply current, regeneration, frequency-dependent effects from the backplane
or housing, or losses you haven't entered for the inductor or driver.

### Save the calculation

**Save report** produces printable HTML. **Export JSON** records the inputs,
driver limits, checks and source of the winding data in SI units.

Both formats include hot phase resistance, winding and external series
inductance, ideal thrust, and phase and line-to-line back-EMF amplitudes at
the target speed. The thrust estimate uses the force constant and phase
current amplitude. Back-EMF follows the balanced-star convention.
Checks that need a missing constant stay unevaluated. For invalid or
unsupported inputs, the exports show validation errors in place of results.

## Inspect fields and copper loss

Open **Field and loss settings** on the right of the viewport. This selects
**Fields** in the simulation panel and switches **Top-down** to 3D. If you're
already looking from **Front** or **Left**, the camera stays there. Opening
**Coil ends** returns to **Top-down** so you can pick the endpoints.

In **3D fields and heat**, the default source is **Coil currents, routed
estimate**. Set the electrical angle and peak phase current, then choose
**Sample active geometry** to recalculate the field. The colours show
cycle-average copper loss (I²R) in W/m, not temperature.

### Routed estimate

You can use this estimate before auditing a design. It applies the
Biot-Savart law to signed branch currents in the routed copper's resistor
network, including vias and the straight chords that approximate arcs.
For phase nets in sorted order, the imposed current is
`I_k = I_peak cos(theta - 2 pi k/N)`, positive from input to output.
This gives a snapshot of winding currents. It doesn't solve a voltage-driven
delta circuit.

The model omits external leads, terminal buses and return wiring. It uses
half the trace width as the softened filament core radius rather than solving
the current distribution across the copper. It ignores magnetic-material
reaction and makes no claim to finite-element accuracy. You can add analytical
magnet vectors in free space.

### Audited finite copper

This source requires exact geometry, placement and a finite return path.
If the coil field calculation fails, neither source substitutes a magnet-only
field.
