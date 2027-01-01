# How the Linea Classic S works

Follow water through a two-group La Marzocco Linea Classic S, from the mains supply to espresso, steam and the drain. Pressures are gauge pressures. Values marked *typical* are estimates or general espresso practice. The others come from La Marzocco and its distributors.

## Meet the Linea

The Linea has shaped specialty cafés for three decades. Its defining idea is **two independent boilers**: 3.4 L for brewing and 7 L for steam and hot water. Each holds its own pressure and temperature.

This is the two-group auto-volumetric Classic S. It weighs 59 kg and is rated for about 400 espresso cups an hour.

- Pressure: 9 / 1.4 bar
- Temperature: 93.5 / 126.5 °C
- Layers: exterior, fittings, chassis, insulation, internal, consumable
- Camera: [0.9, 0.65, 1.3] -> [0, 0.22, 0]

## Water supply

Cold, filtered drinking water arrives through a braided 3/8" hose. La Marzocco asks for 2 to 6 bar at the supply and tightly controlled water: 90–150 ppm dissolved solids and 70–100 ppm hardness. Staying in range limits scale and corrosion inside the machine and keeps the coffee tasting right.

- Pressure: 2–6 bar
- Temperature: 20 °C (typical)
- Components: supply_hose, pump_head
- Camera: [0.8, -0.4, 0.8] -> [0.25, -0.72, 0.04]
- Flow (cold): [0.42, -0.78, 0.12], [0.33, -0.78, 0.12], [0.25, -0.76, 0.11], [0.235, -0.72, 0.08], [0.235, -0.72, 0.045]

## The pump builds pressure

Under the counter, a 330 W motor spins a **rotary vane pump** rated at 200 litres per hour. Sliding vanes trap water and squeeze it toward the outlet. An adjustable bypass recirculates the excess and holds the output steady at **9 bar**, about nine times the pressure of the atmosphere.

The controller starts the pump whenever a group brews or the steam boiler needs refilling. A check valve on the outlet keeps water from flowing back.

- Pressure: 3 → 9 bar
- Temperature: 20 °C (typical)
- Components: pump_motor, pump_head, pump_check_valve
- Camera: [0.612, -0.514, 0.55] -> [0.106, -0.717, -0.006]
- Flow (cold): [0.235, -0.72, 0.045], [0.235, -0.72, 0], [0.235, -0.68, 0], [0.235, -0.62, 0]

## Into the machine

Pressurized water climbs a second braided hose and enters under the front right corner. A copper line carries it to a tee on the right side of the frame, where it splits between the coffee circuit and the steam circuit.

- Pressure: 9 bar
- Temperature: 20 °C (typical)
- Components: inlet_hose, inlet_fitting, line_inlet, inlet_tee
- Camera: [1.351, 0.12, 1.427] -> [0.229, -0.21, 0.073]
- Flow (cold): [0.235, -0.62, 0], [0.235, -0.5, 0.02], [0.21, -0.25, 0.12], [0.196, -0.08, 0.179], [0.196, 0.03, 0.179], [0.196, 0.068, 0.179], [0.196, 0.08, 0.179], [0.23, 0.08, 0.13], [0.262, 0.084, 0.115], [0.262, 0.116, 0.1], [0.262, 0.15, 0.04], [0.262, 0.15, 0], [0.262, 0.15, -0.02]

## Filling the coffee boiler

The upward branch passes a check valve, runs across the machine to a four-way manifold and drops into the coffee boiler. No shutoff valve sits between the pump and this boiler, so pump pressure reaches it directly.

The coffee boiler is kept **completely full**. At installation a technician opens a small bleed screw on each group cap to let trapped air escape.

- Pressure: 9 bar
- Temperature: 20 °C (typical)
- Components: inlet_tee, coffee_check_valve, line_coffee_supply, coffee_manifold, line_coffee_feed, coffee_boiler
- Camera: [0.679, 0.739, 0.774] -> [0.012, 0.2, 0.005]
- Flow (cold): [0.262, 0.15, -0.02], [0.262, 0.235, -0.02], [0.262, 0.292, -0.02], [0.24, 0.292, -0.05], [0.02, 0.292, -0.05], [0, 0.292, -0.05], [0, 0.272, -0.05], [0, 0.262, -0.048], [0, 0.252, -0.03], [0, 0.211, 0.006]

## Filling the steam boiler

The other branch leads to the **autofill valve**. A metal probe hangs inside the steam boiler. When the water drops below its tip, the electrical path to ground breaks, and the controller opens the valve and runs the pump until the water touches the probe again.

The boiler stays only partly full, leaving headroom for steam. A second probe reaches 10 mm deeper and raises a low-level alarm if the water drops that far.

- Pressure: 9 → 1.4 bar
- Temperature: 20 → 126.5 °C
- Components: inlet_tee, line_autofill_in, autofill_valve, line_autofill_out, steam_check_valve, line_steam_fill, level_probe, low_level_probe
- Camera: [0.808, 0.687, 0.458] -> [0.105, 0.233, -0.132]
- Flow (cold): [0.262, 0.15, -0.02], [0.262, 0.15, -0.04], [0.262, 0.15, -0.07], [0.262, 0.15, -0.12], [0.262, 0.15, -0.15], [0.262, 0.165, -0.16], [0.262, 0.225, -0.16], [0.262, 0.345, -0.16], [0.24, 0.352, -0.16], [0.07, 0.352, -0.16], [0.07, 0.345, -0.148], [0.07, 0.32, -0.148], [0.07, 0.235, -0.148]

## Heating and PID control

A **1400 W** element heats the coffee boiler and a **3000 W** element heats the steam boiler. Warm-up takes about 20–25 minutes.

Each boiler has a probe and its own **PID loop**, which switches a solid-state relay and eases off near the target. Brew water holds within ±0.5 °C. A 130 °C safety thermostat backs up each loop.

- Pressure: 9 / 1.4 bar
- Temperature: 93.5 / 126.5 °C
- Components: coffee_element, coffee_probe, coffee_thermostat, steam_element, steam_probe, steam_thermostat, ssr_coffee, ssr_steam, control_board
- Camera: [-0.9, 0.617, 0.887] -> [-0.002, 0.194, -0.024]
- Flow (heat): [-0.23, 0.2, 0.006], [0.19, 0.2, 0.006]
- Flow (heat): [-0.215, 0.205, -0.148], [0.17, 0.205, -0.148]
- Flow (heat): [-0.1, 0.2, 0.006], [-0.1, 0.25, 0.006]
- Flow (heat): [0.1, 0.2, 0.006], [0.1, 0.25, 0.006]

## Expansion and the gauge

Water expands as it heats. In a sealed, full boiler that adds about 3 bar, so the gauge often reads 11–12 bar while the machine idles. The **expansion valve** in the drain box starts to weep around 10–11 bar and keeps pressure from passing 12 bar.

Two thin capillary lines feed the dual gauge. The lower scale shows brew pressure and the upper scale shows steam pressure.

- Pressure: 9 → 12 bar
- Temperature: 93.5 °C
- Components: coffee_manifold, line_expansion, expansion_valve, drain_box, line_gauge_brew, line_gauge_steam, pressure_gauge
- Camera: [-0.734, 0.471, 0.9] -> [-0.098, 0.194, 0.071]
- Flow (drain): [0, 0.292, -0.05], [-0.02, 0.292, -0.05], [-0.24, 0.292, -0.05], [-0.27, 0.27, -0.04], [-0.272, 0.2, -0.02], [-0.272, 0.15, 0.05], [-0.262, 0.116, 0.1], [-0.258, 0.062, 0.15], [-0.245, 0.062, 0.15], [-0.2, 0.062, 0.15]
- Flow (hot): [0, 0.292, -0.03], [-0.02, 0.3, -0.02], [-0.03, 0.33, 0.04], [-0.03, 0.335, 0.11], [-0.03, 0.345, 0.16], [-0.01, 0.35, 0.175], [-0.01, 0.35, 0.19]
- Flow (steam): [-0.145, 0.365, -0.148], [-0.145, 0.375, -0.12], [-0.04, 0.345, -0.06], [0.02, 0.33, 0], [0.03, 0.335, 0.11], [0.03, 0.345, 0.16], [0.01, 0.35, 0.175], [0.01, 0.35, 0.19]

## Saturated groups

Each group is a hollow stainless body **welded directly to the coffee boiler**. Boiler water fills the neck and body of each group and circulates freely between them. The whole group therefore stays close to boiler temperature, shot after shot.

- Pressure: 9–12 bar
- Temperature: 93.5 °C
- Components: coffee_boiler, group_left, group_right
- Camera: [-0.779, 0.605, 0.849] -> [-0.001, 0.231, 0.055]
- Flow (hot): [-0.12, 0.225, 0.02], [-0.12, 0.27, 0.06], [-0.12, 0.302, 0.11], [-0.12, 0.305, 0.19], [-0.135, 0.298, 0.15], [-0.13, 0.29, 0.1], [-0.13, 0.255, 0.062], [-0.13, 0.205, 0.03]
- Flow (hot): [0.12, 0.225, 0.02], [0.12, 0.27, 0.06], [0.12, 0.302, 0.11], [0.12, 0.305, 0.19], [0.105, 0.298, 0.15], [0.11, 0.29, 0.1], [0.11, 0.255, 0.062], [0.11, 0.205, 0.03]

## Starting a shot

The barista tamps 17 g of ground coffee into the basket and locks the portafilter into the bayonet ring. Pressing a button tells the controller to start the pump and energize that group's **three-way solenoid valve**. The red display above the buttons counts the seconds.

Short and long presses on the first two buttons store four doses per group. The third button runs continuously.

- Pressure: 9 bar
- Temperature: 93.5 °C
- Components: keypad_left, display_left, control_board, brew_valve_left, portafilter_left
- Camera: [-0.547, 0.407, 0.913] -> [-0.075, 0.219, 0.205]

## Restricting and measuring the flow

Brew water leaves through the **left side** of the group neck. It first squeezes through a **0.8 mm restrictor**, which limits free flow to about 400 ml in 30 seconds.

Next it spins a small impeller inside the flowmeter above the group. Two magnets in the impeller send two pulses per revolution. The controller counts them and stops the shot at the programmed volume.

- Pressure: 9 bar
- Temperature: 93.5 °C
- Components: restrictor_left, line_flowmeter_left, flowmeter_left, line_brew_left, brew_valve_left
- Camera: [-0.444, 0.407, 0.332] -> [-0.139, 0.275, 0.048]
- Flow (hot): [-0.12, 0.28, 0.07], [-0.153, 0.266, 0.062], [-0.169, 0.266, 0.062], [-0.19, 0.27, 0.062], [-0.195, 0.3, 0.04], [-0.185, 0.326, 0.006], [-0.155, 0.326, 0.006], [-0.13, 0.33, 0.018], [-0.155, 0.326, 0.03], [-0.18, 0.326, 0.03], [-0.182, 0.29, 0.076], [-0.175, 0.24, 0.082], [-0.142, 0.24, 0.079], [-0.12, 0.24, 0.079]

## Through the valve and back into the group

The open solenoid lets water climb the copper line on the **right side** and re-enter the group. Inside, a separate tube carries it through the surrounding boiler water to the center of the group floor, which keeps it hot on the way.

- Pressure: 9 bar
- Temperature: 93.5 °C
- Components: brew_valve_left, line_group_feed_left, group_tube_left, diffuser_screw_left
- Camera: [0.134, 0.354, 0.376] -> [-0.114, 0.238, 0.112]
- Flow (hot): [-0.12, 0.24, 0.079], [-0.098, 0.24, 0.079], [-0.07, 0.244, 0.084], [-0.062, 0.295, 0.088], [-0.062, 0.305, 0.13], [-0.087, 0.3, 0.14], [-0.1, 0.302, 0.16], [-0.112, 0.302, 0.17], [-0.12, 0.3, 0.173], [-0.12, 0.292, 0.173]

## Extraction

Water jets sideways from the diffuser screw, spreads across the 57.5 mm screen and soaks the puck. The fine grounds resist the flow, so pressure builds to 9 bar.

In a *typical* 25–30 seconds it extracts sugars, acids and oils, with CO₂ forming the crema. About 34 g of espresso leaves through the two spouts.

- Pressure: 9 → 0 bar
- Temperature: 93.5 °C
- Components: diffuser_screw_left, shower_screen_left, group_gasket_left, puck_left, basket_left
- Camera: [-0.232, 0.265, 0.54] -> [-0.122, 0.221, 0.179]
- Flow (hot): [-0.12, 0.292, 0.173], [-0.12, 0.28, 0.173], [-0.142, 0.278, 0.173]
- Flow (hot): [-0.12, 0.28, 0.173], [-0.098, 0.278, 0.173]
- Flow (coffee): [-0.13, 0.264, 0.173], [-0.128, 0.253, 0.173], [-0.128, 0.232, 0.173], [-0.138, 0.2, 0.181], [-0.138, 0.15, 0.181]
- Flow (coffee): [-0.11, 0.264, 0.173], [-0.112, 0.253, 0.173], [-0.112, 0.232, 0.173], [-0.102, 0.2, 0.181], [-0.102, 0.15, 0.181]

## Releasing pressure

When the dose is reached the solenoid closes. Its third port opens the space above the puck to the drain, and the leftover pressure escapes with a short hiss. The puck is left firm and the portafilter is safe to remove. The same path carries away detergent during backflush cleaning.

- Pressure: 9 → 0 bar
- Temperature: 90 °C (typical)
- Components: brew_valve_left, line_group_feed_left, group_tube_left, line_exhaust, drain_box
- Camera: [-0.616, 0.316, 0.723] -> [-0.141, 0.161, 0.13]
- Flow (drain): [-0.12, 0.292, 0.173], [-0.12, 0.3, 0.173], [-0.112, 0.302, 0.17], [-0.1, 0.302, 0.16], [-0.087, 0.3, 0.14], [-0.062, 0.305, 0.13], [-0.062, 0.295, 0.088], [-0.07, 0.244, 0.084], [-0.098, 0.24, 0.079], [-0.12, 0.24, 0.079], [-0.12, 0.187, 0.078], [-0.12, 0.172, 0.072], [-0.235, 0.166, 0.072], [-0.24, 0.114, 0.096], [-0.238, 0.062, 0.11], [-0.219, 0.062, 0.11], [-0.19, 0.055, 0.11]

## Making steam

In the sealed steam boiler, water at 126.5 °C produces about **1.4 bar** of steam, inside the 1.2–1.5 bar working range. While the boiler warms, the **vacuum breaker** vents air. Once it is hot enough, a shape-memory spring seals it. As the machine cools it opens again so a vacuum cannot form. A factory-sealed **safety valve** vents the boiler if pressure ever reaches 1.8 bar.

- Pressure: 1.2–1.5 bar
- Temperature: 126.5 °C
- Components: steam_element, vacuum_breaker, safety_valve, line_safety_vent
- Camera: [-0.572, 0.672, 0.385] -> [-0.027, 0.247, -0.158]
- Flow (steam): [-0.12, 0.21, -0.148], [-0.12, 0.3, -0.148]
- Flow (steam): [0, 0.21, -0.148], [0, 0.3, -0.148]
- Flow (steam): [0.12, 0.21, -0.148], [0.12, 0.3, -0.148]

## Steaming milk

Half a turn of the knob fully opens the steam valve. Steam runs from the top of the boiler out through four 1.5 mm holes, heating the milk and whipping in air. La Marzocco suggests stopping at 65–70 °C.

An anti-suction valve keeps milk from being drawn back as the wand cools.

- Pressure: 1.4 bar → 0 bar
- Temperature: 126.5 °C
- Components: steam_knob_right, steam_shutoff_right, line_steam_right, steam_valve_right, anti_suction_right, steam_wand_right, steam_tip_right
- Camera: [1.159, 0.659, 0.298] -> [0.263, 0.248, 0.087]
- Flow (steam): [0.15, 0.29, -0.148], [0.185, 0.32, -0.103], [0.193, 0.336, -0.083], [0.223, 0.35, -0.06], [0.27, 0.345, 0.02], [0.278, 0.335, 0.1], [0.278, 0.354, 0.13], [0.278, 0.354, 0.15], [0.278, 0.354, 0.194], [0.281, 0.298, 0.194], [0.281, 0.272, 0.195], [0.282, 0.258, 0.208], [0.284, 0.246, 0.244], [0.285, 0.228, 0.259], [0.29, 0.15, 0.268], [0.291, 0.13, 0.27]

## Hot water

For tea or an Americano, the hot water button opens a valve for a programmed time. Boiler pressure alone pushes water up a dip tube from below the surface; the pump stays off by default. Some of it flashes to steam on the way out, leaving it near 98 °C (*typical*), and a diffuser calms the flow. The machine can supply about 16 litres an hour.

- Pressure: 1.4 bar → 0 bar
- Temperature: 126.5 → 98 °C
- Components: hot_water_button, dip_tube, line_hot_water, hot_water_valve, hot_water_spout
- Camera: [0.826, 0.414, 0.438] -> [0.176, 0.26, 0.067]
- Flow (hot): [0.125, 0.2, -0.123], [0.125, 0.313, -0.123], [0.125, 0.316, -0.123], [0.125, 0.35, -0.123], [0.2, 0.345, -0.06], [0.225, 0.34, 0.04], [0.218, 0.372, 0.11], [0.218, 0.38, 0.172], [0.218, 0.372, 0.172], [0.218, 0.298, 0.172], [0.218, 0.243, 0.172], [0.218, 0.16, 0.172]

## Drainage

Spills and rinses fall through the wire grid into a sloped tray and on into the drain box. The same box collects exhaust from both groups and drips from the expansion valve. A reinforced hose carries it all away by gravity.

- Pressure: 0 bar
- Temperature: Warm (typical)
- Components: drain_box, drain_hose, line_exhaust, expansion_valve
- Camera: [-0.594, 0.445, 0.968] -> [-0.04, 0.072, 0.168]
- Flow (drain): [0.2, 0.122, 0.2], [0.2, 0.098, 0.2], [-0.146, 0.088, 0.17], [-0.146, 0.04, 0.12], [-0.146, 0.032, 0.099], [-0.146, -0.1, 0.099]
- Flow (drain): [0.15, 0.174, 0.072], [-0.235, 0.166, 0.072], [-0.24, 0.114, 0.096], [-0.238, 0.062, 0.11], [-0.219, 0.062, 0.11]

## The control system

Everything is coordinated by one control board in a box beneath the drip tray. Mains power enters through the rotary switch. The board reads the probes and flowmeters, drives the heating relays, valves and pump, and can talk to the La Marzocco Pro app over Wi-Fi.

- Components: terminal_block, main_switch, switch_knob, electronics_box, control_board, ssr_coffee, ssr_steam, fuse_holders, wifi_gateway, emi_filter, harness_power, harness_signal, harness_valves
- Camera: [-0.568, 0.596, 1.105] -> [-0.045, 0.109, 0.117]
