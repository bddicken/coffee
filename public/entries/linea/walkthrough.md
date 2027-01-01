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

Pressurized water climbs a second braided hose and enters through a fitting at the front of the right-hand base rail, just behind the drip tray. A short copper line carries it to a tee low on the right side of the frame, where it splits between the coffee circuit and the steam circuit.

- Pressure: 9 bar
- Temperature: 20 °C (typical)
- Components: inlet_hose, inlet_fitting, line_inlet, inlet_tee
- Camera: [1.363, 0.101, 1.358] -> [0.252, -0.225, 0.019]
- Flow (cold): [0.235, -0.62, 0], [0.235, -0.5, 0.01], [0.232, -0.25, 0.05], [0.234, -0.08, 0.06], [0.234, 0.07, 0.06], [0.234, 0.108, 0.06], [0.234, 0.122, 0.06], [0.24, 0.13, 0.05], [0.262, 0.13, 0.025], [0.262, 0.13, 0.005], [0.262, 0.13, -0.02]

## Filling the coffee boiler

The upward branch passes a check valve, runs across the front of the coffee boiler to a four-way manifold and drops into the top of the boiler. No shutoff valve sits between the pump and this boiler, so pump pressure reaches it directly.

The coffee boiler is kept **completely full**. At installation a technician opens a small bleed screw on each group cap to let trapped air escape.

- Pressure: 9 bar
- Temperature: 20 °C (typical)
- Components: inlet_tee, coffee_check_valve, line_coffee_supply, coffee_manifold, line_coffee_feed, coffee_boiler
- Camera: [0.675, 0.731, 0.769] -> [0.015, 0.198, 0.008]
- Flow (cold): [0.262, 0.13, -0.02], [0.262, 0.215, -0.02], [0.262, 0.3, -0.02], [0.25, 0.322, 0], [0.215, 0.328, 0.05], [0.02, 0.328, 0.05], [0, 0.328, 0.05], [0, 0.328, 0.03], [0, 0.322, 0], [0, 0.3, -0.01], [0, 0.272, -0.01], [0, 0.211, 0.006]

## Filling the steam boiler

The other branch leads to the **autofill valve**. A metal probe hangs inside the steam boiler. When the water drops below its tip, the electrical path to ground breaks, and the controller opens the valve and runs the pump until the water touches the probe again.

The boiler stays only partly full, leaving headroom for steam. A second probe reaches 10 mm deeper and raises a low-level alarm if the water drops that far.

- Pressure: 9 → 1.4 bar
- Temperature: 20 → 126.5 °C
- Components: inlet_tee, line_autofill_in, autofill_valve, line_autofill_out, steam_check_valve, line_steam_fill, level_probe, low_level_probe
- Camera: [0.827, 0.668, 0.438] -> [0.137, 0.223, -0.141]
- Flow (cold): [0.262, 0.13, -0.02], [0.262, 0.13, -0.04], [0.262, 0.13, -0.07], [0.262, 0.13, -0.12], [0.262, 0.13, -0.18], [0.262, 0.145, -0.19], [0.262, 0.205, -0.19], [0.262, 0.345, -0.19], [0.245, 0.358, -0.19], [0.022, 0.358, -0.186], [0.011, 0.35, -0.182], [0.011, 0.312, -0.182], [0.011, 0.235, -0.182]

## Heating and PID control

A **1400 W** element heats the coffee boiler and a **3000 W** element heats the steam boiler. Warm-up takes about 20–25 minutes.

Each boiler has a probe and its own **PID loop**, which switches a solid-state relay and eases off near the target. Brew water holds within ±0.5 °C. A 130 °C safety thermostat backs up each loop.

- Pressure: 9 / 1.4 bar
- Temperature: 93.5 / 126.5 °C
- Components: coffee_element, coffee_probe, coffee_thermostat, steam_element, steam_probe, steam_thermostat, ssr_coffee, ssr_steam, control_board
- Camera: [-0.849, 0.575, 0.738] -> [-0.049, 0.198, -0.073]
- Flow (heat): [-0.23, 0.2, 0.006], [0.19, 0.2, 0.006]
- Flow (heat): [-0.215, 0.205, -0.148], [0.17, 0.205, -0.148]
- Flow (heat): [-0.1, 0.2, 0.006], [-0.1, 0.25, 0.006]
- Flow (heat): [0.1, 0.2, 0.006], [0.1, 0.25, 0.006]

## Expansion and the gauge

Water expands as it heats. In a sealed, full boiler that adds about 3 bar, so the gauge often reads 11–12 bar while the machine idles. The **expansion valve** in the drain box starts to weep around 10–11 bar and keeps pressure from passing 12 bar.

Two thin capillary lines feed the dual gauge. The upper scale shows brew pressure and the lower scale shows steam pressure.

- Pressure: 9 → 12 bar
- Temperature: 93.5 °C
- Components: coffee_manifold, line_expansion, expansion_valve, drain_box, line_gauge_brew, line_gauge_steam, pressure_gauge
- Camera: [-0.682, 0.452, 0.894] -> [-0.08, 0.19, 0.11]
- Flow (drain): [0, 0.328, 0.05], [-0.02, 0.328, 0.05], [-0.212, 0.328, 0.05], [-0.226, 0.315, 0.06], [-0.226, 0.16, 0.062], [-0.215, 0.15, 0.058], [-0.12, 0.148, 0.058], [-0.105, 0.14, 0.058], [-0.105, 0.072, 0.058], [-0.105, 0.062, 0.068], [-0.105, 0.062, 0.125]
- Flow (hot): [0, 0.328, 0.07], [-0.01, 0.332, 0.09], [-0.02, 0.336, 0.115], [-0.02, 0.342, 0.16], [-0.01, 0.35, 0.176], [-0.01, 0.35, 0.19]
- Flow (steam): [-0.099, 0.345, -0.138], [-0.09, 0.35, -0.11], [-0.06, 0.345, -0.06], [-0.015, 0.34, -0.02], [-0.014, 0.345, 0.04], [-0.014, 0.345, 0.1], [0.015, 0.345, 0.12], [0.02, 0.345, 0.16], [0.01, 0.35, 0.176], [0.01, 0.35, 0.19]

## Saturated groups

Each group is a hollow stainless body **welded directly to the coffee boiler**. Boiler water fills the neck and body of each group and circulates freely between them. The whole group therefore stays close to boiler temperature, shot after shot.

- Pressure: 9–12 bar
- Temperature: 93.5 °C
- Components: coffee_boiler, group_left, group_right
- Camera: [-0.781, 0.606, 0.851] -> [-0.001, 0.231, 0.055]
- Flow (hot): [-0.12, 0.225, 0.02], [-0.12, 0.27, 0.06], [-0.12, 0.302, 0.11], [-0.12, 0.305, 0.19], [-0.135, 0.298, 0.15], [-0.13, 0.29, 0.1], [-0.13, 0.255, 0.062], [-0.13, 0.205, 0.03]
- Flow (hot): [0.12, 0.225, 0.02], [0.12, 0.27, 0.06], [0.12, 0.302, 0.11], [0.12, 0.305, 0.19], [0.105, 0.298, 0.15], [0.11, 0.29, 0.1], [0.11, 0.255, 0.062], [0.11, 0.205, 0.03]

## Starting a shot

The barista tamps 17 g of ground coffee into the basket and locks the portafilter into the bayonet ring. Pressing a button tells the controller to start the pump and energize that group's **three-way solenoid valve**. The red display above the buttons counts the seconds.

Short and long presses on the first two buttons store four doses per group. The third button runs continuously.

- Pressure: 9 bar
- Temperature: 93.5 °C
- Components: keypad_left, display_left, control_board, brew_valve_left, portafilter_left
- Camera: [-0.52, 0.407, 0.829] -> [-0.047, 0.218, 0.119]

## Measuring and restricting the flow

Brew water leaves through the **left side** of the group neck and spins a small impeller inside the flowmeter that rests on the neck. Two magnets in the impeller send two pulses per revolution. The controller counts them and stops the shot at the programmed volume.

Just before the solenoid valve, the water squeezes through a **0.8 mm restrictor** seated in the end of the tube. It limits free flow to about 400 ml in 30 seconds.

- Pressure: 9 bar
- Temperature: 93.5 °C
- Components: line_flowmeter_left, flowmeter_left, line_brew_left, restrictor_left, brew_valve_left
- Camera: [-0.409, 0.374, 0.3] -> [-0.137, 0.256, 0.046]
- Flow (hot): [-0.12, 0.28, 0.07], [-0.165, 0.285, 0.078], [-0.182, 0.287, 0.078], [-0.2, 0.294, 0.06], [-0.206, 0.3, 0.025], [-0.196, 0.3, -0.002], [-0.175, 0.298, -0.005], [-0.15, 0.298, -0.005], [-0.12, 0.298, 0.005], [-0.15, 0.298, 0.015], [-0.17, 0.298, 0.015], [-0.186, 0.292, 0.03], [-0.19, 0.272, 0.052], [-0.182, 0.248, 0.072], [-0.165, 0.24, 0.079], [-0.148, 0.24, 0.079], [-0.12, 0.24, 0.079]

## Through the valve and back into the group

The open solenoid lets water climb the copper line on the **right side** and re-enter the group. Inside, a separate tube carries it along the whole neck, through the surrounding boiler water, to the center of the group floor, which keeps it hot on the way.

- Pressure: 9 bar
- Temperature: 93.5 °C
- Components: brew_valve_left, line_group_feed_left, group_tube_left, diffuser_screw_left
- Camera: [0.137, 0.352, 0.368] -> [-0.111, 0.236, 0.104]
- Flow (hot): [-0.12, 0.24, 0.079], [-0.098, 0.24, 0.079], [-0.075, 0.24, 0.079], [-0.058, 0.248, 0.079], [-0.052, 0.265, 0.078], [-0.058, 0.281, 0.078], [-0.075, 0.285, 0.078], [-0.112, 0.287, 0.08], [-0.12, 0.292, 0.095], [-0.12, 0.3, 0.12], [-0.12, 0.306, 0.16], [-0.12, 0.3, 0.173], [-0.12, 0.292, 0.173]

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
- Camera: [-0.603, 0.306, 0.705] -> [-0.143, 0.156, 0.13]
- Flow (drain): [-0.12, 0.292, 0.173], [-0.12, 0.3, 0.173], [-0.12, 0.306, 0.16], [-0.12, 0.3, 0.12], [-0.12, 0.292, 0.095], [-0.112, 0.287, 0.08], [-0.075, 0.285, 0.078], [-0.058, 0.281, 0.078], [-0.052, 0.265, 0.078], [-0.058, 0.248, 0.079], [-0.075, 0.24, 0.079], [-0.098, 0.24, 0.079], [-0.12, 0.24, 0.079], [-0.12, 0.187, 0.079], [-0.12, 0.129, 0.079], [-0.225, 0.128, 0.079], [-0.236, 0.12, 0.079], [-0.236, 0.075, 0.07], [-0.215, 0.062, 0.066], [-0.2, 0.062, 0.072], [-0.2, 0.062, 0.085], [-0.2, 0.055, 0.11]

## Making steam

In the sealed steam boiler, water at 126.5 °C produces about **1.4 bar** of steam, inside the 1.2–1.5 bar working range. While the boiler warms, the **vacuum breaker** vents air. Once it is hot enough, a shape-memory spring seals it. As the machine cools it opens again so a vacuum cannot form. A factory-sealed **safety valve** vents the boiler through a hose to the drain if pressure ever reaches 1.8 bar.

- Pressure: 1.2–1.5 bar
- Temperature: 126.5 °C
- Components: steam_element, vacuum_breaker, safety_valve, line_safety_vent
- Camera: [-0.77, 0.762, 0.582] -> [-0.043, 0.194, -0.142]
- Flow (steam): [-0.12, 0.21, -0.148], [-0.12, 0.3, -0.148]
- Flow (steam): [0, 0.21, -0.148], [0, 0.3, -0.148]
- Flow (steam): [0.12, 0.21, -0.148], [0.12, 0.3, -0.148]
- Flow (steam): [0.048, 0.35, -0.108], [0.04, 0.35, -0.085], [0.015, 0.345, -0.055], [-0.025, 0.325, -0.03], [-0.035, 0.3, 0], [-0.038, 0.28, 0.04], [-0.038, 0.25, 0.074], [-0.038, 0.165, 0.074], [-0.06, 0.16, 0.04], [-0.15, 0.15, 0.04], [-0.165, 0.135, 0.045], [-0.165, 0.09, 0.055], [-0.165, 0.076, 0.07], [-0.165, 0.076, 0.085]

## Steaming milk

Half a turn of the knob fully opens the steam valve. Steam runs from the top of the boiler out through four 1.5 mm holes, heating the milk and whipping in air. La Marzocco suggests stopping at 65–70 °C.

An anti-suction valve keeps milk from being drawn back as the wand cools, and a clear hose carries its drips to the drain.

- Pressure: 1.4 bar → 0 bar
- Temperature: 126.5 °C
- Components: steam_knob_right, steam_shutoff_right, line_steam_right, steam_valve_right, anti_suction_right, line_anti_suction, steam_wand_right, steam_tip_right
- Camera: [1.129, 0.727, 0.291] -> [0.1, 0.256, 0.048]
- Flow (steam): [0.15, 0.29, -0.148], [0.185, 0.305, -0.103], [0.193, 0.321, -0.083], [0.223, 0.35, -0.06], [0.27, 0.345, 0.02], [0.278, 0.335, 0.1], [0.278, 0.354, 0.13], [0.278, 0.354, 0.15], [0.278, 0.354, 0.194], [0.281, 0.298, 0.194], [0.281, 0.272, 0.195], [0.282, 0.258, 0.208], [0.284, 0.246, 0.244], [0.285, 0.228, 0.259], [0.29, 0.15, 0.268], [0.291, 0.13, 0.27]
- Flow (drain): [0.269, 0.388, 0.194], [0.258, 0.388, 0.194], [0.246, 0.38, 0.15], [0.24, 0.382, 0.128], [0.06, 0.382, 0.128], [-0.06, 0.382, 0.128], [-0.195, 0.368, 0.12], [-0.195, 0.368, 0.1], [-0.18, 0.35, 0.075], [-0.18, 0.345, -0.02], [-0.06, 0.335, -0.045], [-0.05, 0.3, -0.05], [-0.05, 0.15, -0.05], [-0.06, 0.14, 0.02], [-0.13, 0.135, 0.03], [-0.14, 0.12, 0.04], [-0.14, 0.09, 0.055], [-0.14, 0.078, 0.07], [-0.14, 0.078, 0.085]

## Hot water

For tea or an Americano, the hot water button opens a valve for a programmed time. Boiler pressure alone pushes water up a dip tube from below the surface; the pump stays off by default. Some of it flashes to steam on the way out, leaving it near 98 °C (*typical*), and a diffuser calms the flow. The machine can supply about 16 litres an hour.

- Pressure: 1.4 bar → 0 bar
- Temperature: 126.5 → 98 °C
- Components: hot_water_button, dip_tube, line_hot_water, hot_water_valve, hot_water_spout
- Camera: [0.846, 0.413, 0.444] -> [0.184, 0.257, 0.067]
- Flow (hot): [0.139, 0.2, -0.125], [0.139, 0.29, -0.125], [0.139, 0.302, -0.103], [0.139, 0.305, -0.103], [0.139, 0.335, -0.103], [0.15, 0.348, -0.09], [0.2, 0.345, -0.055], [0.225, 0.342, 0.04], [0.222, 0.355, 0.11], [0.22, 0.362, 0.135], [0.218, 0.386, 0.16], [0.218, 0.384, 0.172], [0.218, 0.372, 0.172], [0.218, 0.298, 0.172], [0.218, 0.243, 0.172], [0.218, 0.16, 0.172]

## Drainage

Spills and rinses fall through the wire grid into a sloped tray and on into the drain box. Four lines enter through the back of the same box: exhaust from both groups, the safety valve hose, the anti-suction hose and the expansion valve. A reinforced hose carries it all away by gravity.

- Pressure: 0 bar
- Temperature: Warm (typical)
- Components: drain_box, drain_hose, line_exhaust, line_safety_vent, line_anti_suction, expansion_valve
- Camera: [-0.584, 0.415, 0.951] -> [-0.042, 0.051, 0.17]
- Flow (drain): [0.2, 0.122, 0.2], [0.2, 0.098, 0.2], [-0.146, 0.088, 0.17], [-0.146, 0.04, 0.12], [-0.146, 0.032, 0.099], [-0.146, -0.1, 0.099]
- Flow (drain): [0.15, 0.131, 0.079], [-0.225, 0.128, 0.079], [-0.236, 0.12, 0.079], [-0.236, 0.075, 0.07], [-0.215, 0.062, 0.066], [-0.2, 0.062, 0.072], [-0.2, 0.062, 0.085]
- Flow (drain): [-0.06, 0.16, 0.04], [-0.15, 0.15, 0.04], [-0.165, 0.135, 0.045], [-0.165, 0.09, 0.055], [-0.165, 0.076, 0.07], [-0.165, 0.076, 0.085]
- Flow (drain): [-0.13, 0.135, 0.03], [-0.14, 0.12, 0.04], [-0.14, 0.09, 0.055], [-0.14, 0.078, 0.07], [-0.14, 0.078, 0.085]

## The control system

Everything is coordinated by one control board in a box inside the base, behind the drip tray. Mains power enters through the rotary switch. The board reads the probes and flowmeters, drives the heating relays, valves and pump, and can talk to the La Marzocco Pro app over Wi-Fi.

- Components: terminal_block, main_switch, switch_knob, electronics_box, control_board, ssr_coffee, ssr_steam, fuse_holders, wifi_gateway, emi_filter, harness_power, harness_signal, harness_valves
- Camera: [-0.592, 0.587, 0.976] -> [-0.076, 0.106, 0.002]
