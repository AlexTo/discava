export async function submit() {
  try {
    await save();
    setDraft('');
  } catch (error) {
    report(error);
  }
}
