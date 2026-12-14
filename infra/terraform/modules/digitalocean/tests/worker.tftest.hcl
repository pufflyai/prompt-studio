mock_provider "digitalocean" {}
mock_provider "helm" {}
override_module {
  target = module.cloud_release
}
variables {
  name               = "fixture"
  kubernetes_version = "1.36.0-do.0"
  vpc_id             = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
  operator_cidrs     = ["192.0.2.1/32"]
  release = {
    name      = "fixture"
    namespace = "team"
    chart     = "fixture"
    values    = []
    workspace_jobs = {
      principal      = "gateway"
      preview_origin = "https://views.example.test"
      storage_secret = "storage"
      projects = [{
        profile             = jsonencode({ tests = { cpu = "4", memory = "8Gi" }, preview = { cpu = "500m", memory = "512Mi" } })
        image               = "fixture"
        reservation_minutes = 145
        reservation_cents   = 100
      }]
    }
  }
}

run "default_worker_is_too_small" {
  command         = plan
  expect_failures = [digitalocean_kubernetes_node_pool.workspaces]
}

run "select_a_larger_worker" {
  command = plan
  variables { workspace_node_size = "s-8vcpu-16gb" }
  assert {
    condition     = digitalocean_kubernetes_node_pool.workspaces.size == "s-8vcpu-16gb"
    error_message = "Workspace sizing must follow the deployment input."
  }
}
