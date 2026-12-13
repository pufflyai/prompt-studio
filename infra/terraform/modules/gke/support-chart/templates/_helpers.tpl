{{- define "gke-support.rules" -}}
{{- $environment := .Values.monitoring.environment -}}
{{- if or (not (regexMatch "^[a-z][a-z0-9_-]*$" $environment)) (has $environment (list "null" "false" "true" "yes" "no" "off" "on")) -}}
{{- fail "monitoring.environment must be a lowercase environment name" -}}
{{- end -}}
{{- .Files.Get "config/rules.yaml" | replace "__PSTDIO_MONITOR_ENVIRONMENT__" $environment -}}
{{- end -}}
