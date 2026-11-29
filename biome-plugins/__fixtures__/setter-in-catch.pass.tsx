export async function submit() {
  try {
    await save();
    setDraft('');
  } catch (error) {
    report(error);
  }
}

export async function retry() {
  try {
    await save();
  } catch (error) {
    setTimeout(retrySave, 1000);
  }
}
