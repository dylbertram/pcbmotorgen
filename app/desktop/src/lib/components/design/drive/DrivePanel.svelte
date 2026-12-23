<script lang="ts">
  import type { ConfigStore } from "../../../stores/config.svelte";
  import type { DriveSettings } from "../../../types";
  import NumberSetting from "../../ui/NumberSetting.svelte";
  import PanelSection from "../../ui/PanelSection.svelte";
  import CarriagePanel from "./CarriagePanel.svelte";

  let { config }: { config: ConfigStore } = $props();
  function update(patch: Partial<DriveSettings>): void {
    config.drive = { ...config.drive, ...patch };
  }
</script>

<section id="drive-targets-heading" aria-label="Drive & force targets" class="space-y-3">
  <PanelSection title="Current & force">
    <div class="settings-grid">
    <NumberSetting label="Phase amplitude" unit="A" help="Selected phase-current amplitude before PWM ripple, not DC supply current." id="phase-current" value={config.max_current_a} min={0.01} step={0.05} ariaLabel="Phase current (A)" onCommit={(v) => (config.max_current_a = v)} />
    <NumberSetting label="Continuous target" unit="N" id="target-force" value={config.target_force_n} min={0.001} step={0.01} ariaLabel="Continuous target force (N)" onCommit={(v) => (config.target_force_n = v)} />
    <NumberSetting label="Peak target" unit="N" id="peak-force" value={config.peak_force_n} min={0.001} step={0.01} ariaLabel="Peak target force (N)" onCommit={(v) => (config.peak_force_n = v)} />
    </div>
  </PanelSection>

  <CarriagePanel {config} />

  <PanelSection title="Operating point">
    <div class="settings-grid">
    <NumberSetting label="Bus voltage" unit="V" help="Motor supply voltage, such as the negotiated USB-PD rail." id="bus-voltage" value={config.supply_voltage_v} min={0.1} step={0.5} ariaLabel="Bus voltage (V)" onCommit={(v) => (config.supply_voltage_v = v)} />
    <NumberSetting label="PWM" unit="kHz" value={config.drive.pwm_hz / 1e3} min={1} step={10} ariaLabel="PWM frequency (kHz)" onCommit={(v) => update({ pwm_hz: v * 1e3 })} />
    <NumberSetting label="Top speed" unit="m/s" help="Fastest move at full current. Back-EMF consumes more supply voltage as speed rises." equation={String.raw`E = k_e v`} value={config.drive.target_speed_m_s} min={0} step={0.05} ariaLabel="Target speed (m/s)" onCommit={(v) => update({ target_speed_m_s: v })} />
    <NumberSetting label="Ripple limit" unit="%" help="Allowed peak-to-peak PWM ripple as a share of phase current." equation={String.raw`r = \frac{\Delta I_{\mathrm{pp}}}{I_{\mathrm{phase}}}\times 100\%`} value={Math.round(config.drive.ripple_limit_fraction * 100)} min={1} max={200} step={5} ariaLabel="Ripple limit (% of phase current)" onCommit={(v) => update({ ripple_limit_fraction: v / 100 })} />
    <NumberSetting label="Usable bus" unit="%" help="Supply voltage available to the current loop. The remainder leaves control headroom." value={Math.round(config.drive.voltage_headroom * 100)} min={10} max={100} step={5} ariaLabel="Usable bus share (%)" onCommit={(v) => update({ voltage_headroom: v / 100 })} />
    </div>
  </PanelSection>

  <PanelSection title="Thermal limits">
    <div class="settings-grid">
    <NumberSetting label="Winding temp" unit="°C" help="Copper resistance rises about 0.393% per °C above 20 °C." equation={String.raw`R_T = R_{20}\left[1 + 0.00393\,(T - 20)\right]`} value={config.drive.winding_temp_c} min={-40} max={200} step={5} ariaLabel="Winding temperature (°C)" onCommit={(v) => update({ winding_temp_c: v })} />
    <NumberSetting label="Allowed rise" unit="°C" help="Temperature rise used for the IPC-2221 trace ampacity." value={config.drive.allowed_rise_c} min={1} max={100} step={5} ariaLabel="Allowed trace temperature rise (°C)" onCommit={(v) => update({ allowed_rise_c: v })} />
    </div>
  </PanelSection>
</section>
