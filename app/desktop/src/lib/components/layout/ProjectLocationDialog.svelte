<script lang="ts">
  import Field from "../ui/Field.svelte";
  import ModalDialog from "../ui/ModalDialog.svelte";
  import TextField from "../ui/TextField.svelte";
  import Button from "../ui/Button.svelte";
  import { untrack } from "svelte";
  import { pickProjectDirectory } from "../../ipc/project";
  import type { ProjectStore } from "../../stores/project.svelte";
  import { baseName } from "../../utils/paths";
  import { errorMessage } from "../../utils/errorMessage";

  let { projects, onClose }: { projects: ProjectStore; onClose: () => void } = $props();
  let open = $state(true);
  const formId = $props.id();
  let name = $state(untrack(() => projects.fileName ?? projects.defaultFileName));
  let directory = $state<string | null>(untrack(() => projects.directory));
  let picking = $state(false);
  let error = $state<string | null>(null);
  let pending = $derived(projects.busy || picking);
  let folderName = $derived((directory && baseName(directory.replace(/[\\/]+$/, ""))) || directory || "Choose a folder…");

  async function chooseFolder(): Promise<void> {
    picking = true;
    error = null;
    try {
      const selected = await pickProjectDirectory(directory ?? undefined);
      if (selected !== null) directory = selected;
    } catch (e) {
      error = errorMessage(e);
    } finally {
      picking = false;
    }
  }

  async function apply(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    if (pending) return;
    error = null;
    if (!name.trim() || name.trim() === "." || name.trim() === ".." || /^\.(pmmotor|pmsensor)$/i.test(name.trim()) || /[\\/:\x00-\x1f\x7f]/.test(name)) {
      error = "Enter a file name without slashes or colons.";
      return;
    }
    if (directory === null) await chooseFolder();
    if (directory === null) return;
    if (await projects.relocate(name, directory)) onClose();
    else error = projects.error;
  }

  function selectName(node: HTMLInputElement): void {
    node.focus();
    node.setSelectionRange(0, node.value.lastIndexOf(".") > 0 ? node.value.lastIndexOf(".") : node.value.length);
  }
</script>

<ModalDialog bind:open {onClose} busy={pending} size="sm" title="Rename file" description="Change the file name or move it to another folder."
  onOpenAutoFocus={(event) => event.preventDefault()}>
  <form id={formId} onsubmit={apply} class="space-y-2" aria-label="File name and location">
    <Field label="Name" for="project-name" wide>
      <TextField id="project-name" bind:value={name} {@attach selectName} disabled={pending} autocomplete="off" spellcheck="false"
        invalid={error !== null} aria-describedby={error ? "project-location-error" : undefined} />
    </Field>
    <Field label="Folder" wide>
      <Button onclick={chooseFolder} disabled={pending} title={directory ?? "Choose a folder"} aria-label="Choose project folder" class="w-full !justify-start">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 20 20" fill="none" class="shrink-0 text-sky-300"><path d="M2 6V4a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6Z" fill="currentColor" /></svg>
        <span class="truncate">{folderName}</span>
      </Button>
    </Field>
    {#if error}<p id="project-location-error" role="alert" class="text-xs text-rose-300">{error}</p>{/if}
  </form>
  {#snippet footer(close)}
    <Button disabled={pending} onclick={close}>Cancel</Button>
    <Button variant="primary" type="submit" form={formId} disabled={pending}>{pending ? "Working…" : projects.currentPath ? "Apply" : "Save"}</Button>
  {/snippet}
</ModalDialog>
