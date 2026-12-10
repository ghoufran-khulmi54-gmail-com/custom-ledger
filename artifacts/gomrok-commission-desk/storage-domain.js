export function isStorageQuotaError(error) {
  return error?.name === 'QuotaExceededError' ||
    error?.name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    error?.code === 22 ||
    error?.code === 1014 ||
    /quota|storage full|disk full/i.test(String(error?.message || ''));
}

export function writeStorageAtomically(storage, entries) {
  const changes = Object.entries(entries).map(([key, value]) => [key, String(value)]);
  const previous = new Map(changes.map(([key]) => [key, storage.getItem(key)]));
  try {
    for (const [key, value] of changes) storage.setItem(key, value);
  } catch (error) {
    let rollbackError;
    for (const [key] of changes.slice().reverse()) {
      try {
        const value = previous.get(key);
        if (value == null) storage.removeItem(key);
        else storage.setItem(key, value);
      } catch (restoreError) {
        rollbackError ||= restoreError;
      }
    }
    error.localStorageWriteFailure = true;
    error.storageQuotaExceeded = isStorageQuotaError(error);
    if (rollbackError) error.storageRollbackError = rollbackError;
    throw error;
  }
}
