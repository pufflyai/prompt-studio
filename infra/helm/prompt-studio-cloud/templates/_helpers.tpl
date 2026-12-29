{{- define "prompt-studio-cloud.labels" -}}
app.kubernetes.io/part-of: prompt-studio-cloud
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "prompt-studio-cloud.image" -}}
{{- $image := required (printf "%s.image must name a digest-pinned image" .service) .image -}}
{{- if not (regexMatch "^[^[:space:]@]+@sha256:[a-f0-9]{64}$" $image) -}}
{{- fail (printf "%s.image must end in @sha256 followed by 64 lower-case hex characters" .service) -}}
{{- end -}}
{{- $image -}}
{{- end -}}

{{- define "prompt-studio-cloud.env" -}}
{{- $origin := printf "https://%s" .root.Values.host -}}
{{- if eq .service "manager" -}}
- name: MANAGER_HOST
  value: "0.0.0.0"
- name: MANAGER_PORT
  value: "8443"
- name: MANAGER_ORIGIN
  value: {{ printf "%s/accounts" $origin | quote }}
- name: RELAY_AUDIENCE
  value: {{ printf "%s/relay" $origin | quote }}
- name: WORKSPACES_API_BASE_URL
  value: {{ printf "%s/workspaces" $origin | quote }}
- name: CLOUD_ACCESS
  value: {{ .root.Values.manager.cloudAccess | quote }}
{{- if .root.Values.manager.restrictSignIn }}
- name: SIGN_IN_ALLOWLIST
  valueFrom:
    secretKeyRef:
      name: {{ required "manager.runtimeSecret is required" .root.Values.manager.runtimeSecret | quote }}
      key: SIGN_IN_ALLOWLIST
{{- end }}
- name: SESSION_LIFETIME_SECONDS
  value: "604800"
- name: SESSION_UPDATE_AGE_SECONDS
  value: "86400"
- name: ACCESS_LIFETIME_SECONDS
  value: "300"
{{- if .root.Values.manager.metricsEnabled }}
- name: METRICS_HOST
  value: "0.0.0.0"
- name: METRICS_PORT
  value: "9464"
{{- end }}
{{- else if eq .service "relay" -}}
- name: RELAY_HOST
  value: "0.0.0.0"
- name: RELAY_PORT
  value: "8080"
{{- else if eq .service "workspaces" -}}
- name: WORKSPACES_HOST
  value: "0.0.0.0"
- name: WORKSPACES_PORT
  value: "8080"
- name: WORKSPACES_ALLOW_LAUNCH
  value: {{ .root.Values.workspaces.allowLaunch | quote }}
- name: WORKSPACES_ACCOUNT_MANAGER_INTERNAL_ORIGIN
  value: {{ printf "http://%s-manager:8443" .root.Release.Name | quote }}
- name: WORKSPACES_ACCOUNT_MANAGER_ORIGIN
  value: {{ printf "%s/accounts" $origin | quote }}
- name: WORKSPACES_CONTROLLER_ORIGIN
  value: {{ printf "http://pocketcoder-server-live:%v" .root.Values.pocketcoder.service.port | quote }}
{{- $sidecars := .root.Values.pocketcoder.sidecars }}
{{- with .root.Values.workspaces.jobs }}
{{- range $sidecars }}
{{- if eq .name "workspace-admission" }}
{{- range .env }}
{{- if has .name (list "WORKSPACE_JOB_RESERVATIONS" "WORKSPACE_MONTHLY_BUDGET_CENTS") }}
- name: {{ .name }}
  value: {{ required (printf "%s requires a literal value" .name) .value | quote }}
{{- end }}
{{- end }}
{{- end }}
{{- end }}
- name: WORKSPACES_JOBS
  value: {{ .policy | toJson | quote }}
- name: WORKSPACES_PREVIEW_VIEW_ORIGIN
  value: {{ .policy.previewOrigin | quote }}
- name: WORKSPACES_JOB_STORAGE
  valueFrom:
    secretKeyRef:
      name: {{ .storageSecret | quote }}
      key: storage.json
{{- end }}
{{- else if eq .service "psx" -}}
- name: PSX_HOST
  value: "0.0.0.0"
- name: PSX_PORT
  value: "8080"
{{- end }}
{{- if or (eq .service "manager") (eq .service "relay") }}
{{- $settings := index .root.Values .service }}
{{- $seen := dict }}
{{- range $entry := $settings.extraEnv }}
{{- if not (has $entry.name (list "METRICS_HOST" "METRICS_PORT" "MONITORING_ENVIRONMENT" "TELEMETRY_RELEASE" "OTEL_EXPORTER_OTLP_LOGS_ENDPOINT")) }}
{{- fail "Only telemetry variables are supported in manager and relay extraEnv" }}
{{- end }}
{{- if or (hasKey $seen $entry.name) (and $settings.metricsEnabled (hasPrefix "METRICS_" $entry.name)) }}
{{- fail (printf "Duplicate telemetry setting %s" $entry.name) }}
{{- end }}
{{- $_ := set $seen $entry.name true }}
- name: {{ $entry.name }}
  value: {{ required "Telemetry settings require a literal value" $entry.value | quote }}
{{- end }}
{{- end }}
{{- end -}}

{{- define "prompt-studio-cloud.securityContext" -}}
allowPrivilegeEscalation: false
runAsNonRoot: true
runAsUser: 1000
runAsGroup: 1000
capabilities:
  drop: ["ALL"]
seccompProfile:
  type: RuntimeDefault
{{- end -}}
