# How the Linea works

Follow water from the mains supply to the cup. Placeholder content for development.

## Meet the machine

The Linea keeps two separate boilers: one dedicated to brewing coffee and a larger one for steam. Splitting the jobs lets each boiler sit at its ideal temperature.

- Pressure: 9 bar brew · 1.5 bar steam
- Temperature: 93 °C brew · 127 °C steam
- Layers: shell, fittings, frame, internals
- Camera: [1.0, 0.75, 1.5] -> [0, 0.27, 0]

## Building pressure

Filtered mains water enters through the inlet. The motor spins a **rotary vane pump**, which lifts the pressure to a steady 9 bar.

- Pressure: 3 → 9 bar
- Temperature: 20 °C
- Components: water_inlet, pump, pump_motor
- Camera: [-0.6, 0.5, 0.85] -> [0.05, 0.16, -0.15]
- Flow (cold): [-0.05, 0.08, -0.22], [-0.05, 0.11, -0.2], [0.005, 0.12, -0.15], [0.005, 0.21, -0.15]

## Preheating and heating

On its way forward, cold water passes through a coil inside the steam boiler and picks up heat. A PID-controlled element then trims the coffee boiler to exactly 93 °C.

- Pressure: 9 bar
- Temperature: 20 → 93 °C
- Components: brew_line, coffee_boiler, coffee_element, controller
- Camera: [-0.7, 0.75, 0.6] -> [0, 0.3, -0.08]
- Flow (cold): [0.005, 0.21, -0.15], [-0.1, 0.24, -0.16], [-0.18, 0.3, -0.16]
- Flow (hot): [-0.18, 0.3, -0.16], [-0.1, 0.39, -0.16], [0.05, 0.39, -0.16], [0.1, 0.3, -0.1], [0.05, 0.28, -0.02], [0.0, 0.32, -0.005]
- Flow (heat): [-0.15, 0.36, -0.005], [0.2, 0.36, -0.005]

## Pulling the shot

Pressing a dose button opens the solenoid valve. Hot water flows from the coffee boiler through the saturated group and is forced through the puck of ground coffee.

- Pressure: 9 bar
- Temperature: 93 °C
- Components: keypad_left, solenoid_left, group_left, portafilter_left, cup
- Layers: fittings, internals
- Camera: [-0.6, 0.42, 0.75] -> [-0.13, 0.29, 0.12]
- Flow (hot): [-0.05, 0.37, -0.005], [-0.13, 0.36, 0.02], [-0.13, 0.355, 0.12], [-0.13, 0.35, 0.17], [-0.13, 0.3, 0.17]
- Flow (coffee): [-0.13, 0.3, 0.17], [-0.13, 0.26, 0.17], [-0.13, 0.19, 0.17]

## Releasing pressure

When the shot ends, the three-way valve vents the remaining pressure above the puck down to the drain, leaving a dry puck.

- Pressure: 9 → 0 bar
- Temperature: 90 °C
- Components: solenoid_left, drain_line
- Flow (drain): [-0.13, 0.29, 0.03], [-0.13, 0.2, 0.03], [-0.05, 0.12, 0.02], [-0.05, 0.08, 0.02]

## Steaming milk

The steam boiler holds water above its normal boiling point. Opening the valve sends dry steam from the top of the boiler out through the wand, while the autofill line tops the boiler back up.

- Pressure: 1.5 bar
- Temperature: 127 °C
- Components: steam_boiler, steam_element, steam_line, steam_wand_right, fill_line
- Camera: [0.8, 0.8, 0.8] -> [0.08, 0.33, -0.02]
- Flow (steam): [0.15, 0.4, -0.16], [0.15, 0.44, -0.16], [0.15, 0.46, -0.12], [0.28, 0.45, -0.02], [0.28, 0.44, 0.12], [0.28, 0.39, 0.15], [0.28, 0.35, 0.17], [0.3, 0.27, 0.2], [0.3, 0.2, 0.21], [0.3, 0.16, 0.215]
- Flow (cold): [0.005, 0.21, -0.15], [0.15, 0.24, -0.16], [0.18, 0.28, -0.16]
