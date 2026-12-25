use super::AppState;
use crate::{
    ipc::{AppError, Result},
    services::monitor::{self, SystemSnapshot},
};
use serde::Deserialize;
use std::sync::Arc;
use tauri::State;
use uuid::Uuid;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct SnapshotRequest {
    session_id: Uuid,
    generation: u64,
}

#[tauri::command]
pub async fn monitor_snapshot(
    request: serde_json::Value,
    state: State<'_, Arc<AppState>>,
) -> Result<SystemSnapshot> {
    let r: SnapshotRequest = serde_json::from_value(request).map_err(|_| AppError::invalid())?;
    monitor::snapshot(state.inner().clone(), r.session_id, r.generation).await
}
