export async function submit() {
  try {
    await save();
  } catch (error) {
    setDraft('');
  }
}
