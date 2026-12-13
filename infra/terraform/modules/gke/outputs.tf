output "edge_address" {
  value = google_compute_address.edge.address
}

output "image_registry" {
  value = "${var.region}-docker.pkg.dev/${var.project_id}/${google_artifact_registry_repository.cloud.name}"
}

output "sql_connection_name" {
  value = google_sql_database_instance.cloud.connection_name
}

output "sql_proxy_service_account" {
  value = google_service_account.sql_proxy.email
}

output "psx_bucket" {
  value = google_storage_bucket.psx.name
}
