// The Event page's Storage section (#949): Test connection answers in place, so a typed secret
// stays in its field, and Save waits for a test that passed for the values now in the form.
// Without this script the form still works: tenants tests every bucket before it saves.
const form = document.querySelector("[data-lanstage-storage]");
if (form) {
  const fields = form.querySelector("[data-lanstage-bucket]");
  const test = form.querySelector("[data-lanstage-storage-test]");
  const save = form.querySelector("[data-lanstage-storage-save]");
  const answer = form.querySelector("[data-lanstage-storage-answer]");
  const bucket = () => form.querySelector("[data-lanstage-storage-kind]:checked")?.value === "s3";
  const snapshot = () => new URLSearchParams(new FormData(form)).toString();
  let passed = null;

  const update = () => {
    fields.hidden = !bucket();
    test.hidden = !bucket();
    save.disabled = bucket() && passed !== snapshot();
  };

  form.addEventListener("input", update);
  form.addEventListener("change", update);
  test.addEventListener("click", async (event) => {
    event.preventDefault();
    test.disabled = true;
    const sent = snapshot();
    try {
      const response = await fetch(test.formAction, {
        method: "POST",
        headers: { accept: "application/json" },
        body: new URLSearchParams(new FormData(form)),
      });
      const result = await response.json();
      // The answer is the page's own markup, drawn and escaped by admin.
      answer.innerHTML = result.html;
      passed = result.ok ? sent : null;
    } catch {
      answer.textContent = "The test didn't answer. Try again.";
      passed = null;
    } finally {
      test.disabled = false;
      update();
    }
  });
  update();
}
