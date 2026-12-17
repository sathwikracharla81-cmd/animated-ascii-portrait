import { validateImageFile } from "../engine/mathUtils.js";

/**
 * Sets up local file selection and global drag-and-drop photo loading.
 * Never uploads files to any server; all decoding happens locally in memory.
 */
export function setupUploader({
  fileInput,
  dropzone,
  dragOverlay,
  onImageLoaded,
  onError,
}) {
  let dragDepth = 0;

  function processFile(file) {
    const check = validateImageFile(file);
    if (!check.valid) {
      onError(check.error);
      return;
    }

    const reader = new FileReader();
    reader.onerror = () => {
      onError("Could not read the selected file. Please try another image.");
    };
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        if (img.width < 16 || img.height < 16) {
          onError("Image is too small. Please choose a portrait at least 64×64 pixels.");
          return;
        }
        onImageLoaded(img, file.name);
      };
      img.onerror = () => {
        onError("The file appears corrupted or is not a valid image.");
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  fileInput.addEventListener("change", () => {
    const file = fileInput.files?.[0];
    if (file) processFile(file);
    fileInput.value = "";
  });

  // Allow clicking or pressing Enter/Space on the dropzone container
  dropzone.addEventListener("click", (e) => {
    if (e.target.closest("button, label, input")) return;
    fileInput.click();
  });

  dropzone.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      fileInput.click();
    }
  });

  dropzone.addEventListener("dragover", (e) => {
    e.preventDefault();
    dropzone.classList.add("is-dragover");
  });

  dropzone.addEventListener("dragleave", () => {
    dropzone.classList.remove("is-dragover");
  });

  dropzone.addEventListener("drop", (e) => {
    e.preventDefault();
    dropzone.classList.remove("is-dragover");
    dragDepth = 0;
    if (dragOverlay) dragOverlay.hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (file) processFile(file);
  });

  window.addEventListener("dragenter", (e) => {
    if (!e.dataTransfer?.types?.includes("Files")) return;
    dragDepth++;
    if (dragOverlay) dragOverlay.hidden = false;
  });

  window.addEventListener("dragover", (e) => {
    e.preventDefault();
  });

  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 && dragOverlay) {
      dragOverlay.hidden = true;
    }
  });

  window.addEventListener("drop", (e) => {
    e.preventDefault();
    dragDepth = 0;
    if (dragOverlay) dragOverlay.hidden = true;
    // Dropzone handles its own drop event
    if (e.target.closest && e.target.closest("#dropzone")) return;
    const file = e.dataTransfer?.files?.[0];
    if (file) processFile(file);
  });

  return {
    openPicker: () => fileInput.click(),
  };
}
