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
{{- if .root.Values.manager.restrictGoogleSignIn }}
- name: ALLOWED_GOOGLE_SIGN_IN_EMAILS
  valueFrom:
    secretKeyRef:
      name: {{ required "manager.runtimeSecret is required" .root.Values.manager.runtimeSecret | quote }}
      key: ALLOWED_GOOGLE_SIGN_IN_EMAILS
{{- end }}
- name: SESSION_LIFETIME_SECONDS
  value: "604800"
- name: SESSION_UPDATE_AGE_SECONDS
  value: "86400"
- name: ACCESS_LIFETIME_SECONDS
  value: "300"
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
{{- else if eq .service "psx" -}}
- name: PSX_HOST
  value: "0.0.0.0"
- name: PSX_PORT
  value: "8080"
{{- end -}}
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
