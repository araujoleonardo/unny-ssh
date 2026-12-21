use crate::ipc::{AppError, Result};
use uuid::Uuid;
use zeroize::Zeroizing;

pub trait KeyStore: Send + Sync {
    fn load(&self, id: Uuid) -> Result<Zeroizing<[u8; 32]>>;
    fn store(&self, id: Uuid, key: &[u8; 32]) -> Result<()>;
    fn remove(&self, id: Uuid);
}

pub struct SystemKeyStore;

pub fn unavailable() -> AppError {
    AppError::new(
        "SYSTEM_KEY_UNAVAILABLE",
        "Não foi possível acessar a chave no cofre do sistema. Confira se ele está disponível e desbloqueado.",
    )
}

fn entry(id: Uuid) -> Result<keyring::Entry> {
    if !cfg!(any(
        target_os = "windows",
        target_os = "macos",
        target_os = "linux"
    )) {
        return Err(unavailable());
    }
    keyring::Entry::new("com.unny.ssh.vault", &id.to_string()).map_err(|_| unavailable())
}

impl KeyStore for SystemKeyStore {
    fn load(&self, id: Uuid) -> Result<Zeroizing<[u8; 32]>> {
        let secret = Zeroizing::new(entry(id)?.get_secret().map_err(|_| unavailable())?);
        let mut key = Zeroizing::new([0; 32]);
        if secret.len() != key.len() {
            return Err(unavailable());
        }
        key.copy_from_slice(&secret);
        Ok(key)
    }

    fn store(&self, id: Uuid, key: &[u8; 32]) -> Result<()> {
        entry(id)?.set_secret(key).map_err(|_| unavailable())
    }

    fn remove(&self, id: Uuid) {
        if let Ok(entry) = entry(id) {
            let _ = entry.delete_credential();
        }
    }
}

#[cfg(test)]
#[test]
#[ignore = "requires an unlocked system credential store"]
fn native_system_key_store() {
    use rand::{RngCore, rngs::OsRng};
    let id = Uuid::new_v4();
    let mut key = Zeroizing::new([0; 32]);
    OsRng.fill_bytes(key.as_mut());
    let store = SystemKeyStore;
    let result = store.store(id, &key).and_then(|()| store.load(id));
    store.remove(id);
    assert!(result.is_ok_and(|saved| *saved == *key));
    assert!(store.load(id).is_err());
}
