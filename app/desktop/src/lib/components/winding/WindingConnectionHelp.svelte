<script lang="ts">
  import WindingConnectionDiagram from "./WindingConnectionDiagram.svelte";
</script>

<div class="wc-help">
  <figure class="wc-help-item">
    <span class="wc-help-tag">Star (wye)</span>
    <WindingConnectionDiagram kind="star" />
    <figcaption>Windings share a neutral. Free ends connect to the driver.</figcaption>
  </figure>

  <figure class="wc-help-item">
    <span class="wc-help-tag">Delta</span>
    <WindingConnectionDiagram kind="delta" />
    <figcaption>Windings form a ring. Each joint connects to the driver.</figcaption>
  </figure>
</div>

<style>
  .wc-help {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    font-size: 11px;
    line-height: 1.45;
  }
  .wc-help-item {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin: 0;
  }
  .wc-help-tag {
    display: block;
    font-size: 12px;
    font-weight: 600;
    color: rgb(var(--slate-100));
  }
  figcaption {
    color: rgb(var(--slate-300));
    margin: 0;
  }
</style>
