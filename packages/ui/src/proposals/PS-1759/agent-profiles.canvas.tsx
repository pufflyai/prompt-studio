import { Badge, Box, Button, Flex, HStack, Input, Stack, Text } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { HarnessModelPicker } from "@/components/param-editor/harness-model-picker";
import { HarnessParamEditor } from "@/components/param-editor/harness-param-editor";
import type { HarnessParamValues } from "@/components/param-editor/harness-param-values";
import { AlertMessage } from "@/components/primitives/alert";
import { SegmentedControl } from "@/components/primitives/segmented-control";
import { SettingsField, SettingsGroup, SettingsRow } from "@/components/settings/settings-list";
import { SettingsPage } from "@/components/settings/settings-page";
import { withGalleryTheme } from "../../../examples/gallery/gallery-frame";

export default {
  title: "Proposals/PS-1759 Agent profiles",
  fullscreen: true,
  decorators: [withGalleryTheme],
  description:
    "Prototype for reusable agent profiles in Settings. Use the top bar to switch between Agent profiles, Suggest replies and Reviewer model, and toggle the demo Claude Code availability to see unavailable profile guidance. All profiles and selections are synthetic local state.",
} satisfies CanvasMeta;

type HarnessId = "claude-code" | "codex";
type View = "profiles" | "suggestions" | "reviewer";
type EditorState = { mode: "add" } | { mode: "edit"; profileId: string };

interface HarnessModelSelection {
  harnessId: HarnessId;
  model: string;
}

interface AgentProfile extends HarnessModelSelection {
  id: string;
  name: string;
  overrides: HarnessParamValues;
}

interface ProfileDraft extends HarnessModelSelection {
  name: string;
  overrides: HarnessParamValues;
}

interface CustomSuggestion extends HarnessModelSelection {
  overrides: HarnessParamValues;
}

// Synthetic extension icons, matching the harness picker examples.
const svgIcon = (body: string) =>
  `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16">${body}</svg>`)}`;

const HARNESS_ORDER: HarnessId[] = ["claude-code", "codex"];
const HARNESSES: Record<HarnessId, { id: HarnessId; name: string; icon: string }> = {
  "claude-code": {
    id: "claude-code",
    name: "Claude Code",
    icon: svgIcon('<rect x="2" y="2" width="12" height="12" rx="3" fill="#d97757"/>'),
  },
  codex: {
    id: "codex",
    name: "Codex",
    icon: svgIcon('<circle cx="8" cy="8" r="6" fill="#10a37f"/>'),
  },
};

const MODELS_BY_HARNESS: Record<HarnessId, readonly { id: string; name: string }[]> = {
  "claude-code": [
    { id: "haiku-4.5", name: "Haiku 4.5" },
    { id: "sonnet-4.5", name: "Sonnet 4.5" },
    { id: "opus-4.5", name: "Opus 4.5" },
  ],
  codex: [{ id: "codex-default", name: "Codex default" }],
};

const DEFAULT_HARNESS: HarnessId = "codex";
const defaultModelFor = (harnessId: HarnessId) => MODELS_BY_HARNESS[harnessId][0]?.id ?? "";
const defaultHarnessSelection = (): HarnessModelSelection => ({
  harnessId: DEFAULT_HARNESS,
  model: defaultModelFor(DEFAULT_HARNESS),
});

const REASONING_EFFORT_SCHEMA = {
  reasoning_effort: {
    type: "select" as const,
    label: "Reasoning effort",
    description: "How much effort the model spends before replying.",
    defaultValue: "medium",
    options: [
      { label: "Low", value: "low", icon: "level-low" },
      { label: "Medium", value: "medium", icon: "level-mid" },
      { label: "High", value: "high", icon: "level-high" },
    ],
  },
};
const REASONING_DEFAULTS: HarnessParamValues = { reasoning_effort: "medium" };
const EFFORT_LABELS: Record<string, string> = { low: "Low", medium: "Medium", high: "High" };

const INITIAL_PROFILES: AgentProfile[] = [
  {
    id: "light-haiku",
    name: "Light Haiku",
    harnessId: "claude-code",
    model: "haiku-4.5",
    overrides: { reasoning_effort: "low" },
  },
  {
    id: "review-opus",
    name: "Review Opus",
    harnessId: "claude-code",
    model: "opus-4.5",
    overrides: { reasoning_effort: "high" },
  },
];

const modelNameFor = (harnessId: HarnessId, model: string) =>
  MODELS_BY_HARNESS[harnessId].find((option) => option.id === model)?.name ?? model;

const effortLabelFor = (overrides: HarnessParamValues) => {
  const value = overrides.reasoning_effort ?? REASONING_DEFAULTS.reasoning_effort ?? "medium";
  return EFFORT_LABELS[String(value)] ?? String(value);
};

const profileSummary = (profile: AgentProfile) =>
  `${HARNESSES[profile.harnessId].name} · ${modelNameFor(profile.harnessId, profile.model)} · reasoning effort ${effortLabelFor(profile.overrides)}`;

const profileOptionLabel = (profile: AgentProfile) =>
  `${profile.name} (${HARNESSES[profile.harnessId].name} · ${modelNameFor(profile.harnessId, profile.model)})`;

const profileChoice = (profileId: string) => `profile:${profileId}`;
const isProfileChoice = (choice: string) => choice.startsWith("profile:");
const profileIdFromChoice = (choice: string) => choice.slice("profile:".length);

const harnessOptionsFor = (availableHarnesses: Record<HarnessId, boolean>) =>
  HARNESS_ORDER.map((id) => ({ ...HARNESSES[id], disabled: !availableHarnesses[id] }));

const suggestionOptions = (profiles: AgentProfile[]) => [
  ...profiles.map((profile) => ({ id: profileChoice(profile.id), name: profileOptionLabel(profile) })),
  { id: "custom", name: "Custom harness and model" },
];

const reviewerOptions = (profiles: AgentProfile[]) => [
  { id: "runtime-default", name: "Use Runtime default" },
  ...profiles.map((profile) => ({ id: profileChoice(profile.id), name: profileOptionLabel(profile) })),
  { id: "custom", name: "Custom harness and model" },
];

function changeHarness<T extends HarnessModelSelection>(current: T, harnessId: HarnessId): T {
  const models = MODELS_BY_HARNESS[harnessId];
  const keepModel = models.some((option) => option.id === current.model);
  return { ...current, harnessId, model: keepModel ? current.model : (models[0]?.id ?? "") };
}

const VIEW_OPTIONS = [
  { value: "profiles", label: "Agent profiles" },
  { value: "suggestions", label: "Suggest replies" },
  { value: "reviewer", label: "Reviewer model" },
];

const AVAILABILITY_OPTIONS = [
  { value: "available", label: "Available" },
  { value: "unavailable", label: "Unavailable" },
];

const PrototypeToolbar = (props: {
  view: View;
  onViewChange: (view: View) => void;
  claudeAvailable: boolean;
  onClaudeAvailableChange: (available: boolean) => void;
}) => (
  <Box as="header" flexShrink="0" borderBottomWidth="1px" borderColor="border.subtle" bg="bg.subtle">
    <Flex align="center" justify="space-between" gap="md" wrap="wrap" px="lg" py="xs" maxW="3xl" w="full" mx="auto">
      <HStack gap="sm" minW="0" wrap="wrap">
        <Text textStyle="label/XS/medium" color="fg.subtle" whiteSpace="nowrap">
          Prototype · PS-1759
        </Text>
        <SegmentedControl
          size="xs"
          aria-label="Prototype view"
          options={VIEW_OPTIONS}
          value={props.view}
          onValueChange={(value) => props.onViewChange(value as View)}
        />
      </HStack>
      <HStack gap="xs" minW="0" wrap="wrap">
        <Text as="span" textStyle="label/XS/medium" color="fg.muted" whiteSpace="nowrap">
          Demo: Claude Code
        </Text>
        <SegmentedControl
          size="xs"
          aria-label="Demo Claude Code availability"
          options={AVAILABILITY_OPTIONS}
          value={props.claudeAvailable ? "available" : "unavailable"}
          onValueChange={(value) => props.onClaudeAvailableChange(value === "available")}
        />
      </HStack>
    </Flex>
  </Box>
);

const UnavailableProfileWarning = (props: { profile: AgentProfile; context: "suggestions" | "reviewer" }) => {
  const harnessName = HARNESSES[props.profile.harnessId].name;
  const alternative = props.context === "suggestions" ? "another profile" : "another reviewer model";
  const subject = props.context === "suggestions" ? "Suggested replies" : "Adversarial reviews";
  return (
    <AlertMessage status="warning" dismissible={false} title={`${props.profile.name} is unavailable`}>
      {`${props.profile.name} uses ${harnessName}, which is unavailable on this device. Choose ${alternative} or make ${harnessName} available again. ${subject} will not fall back to another model automatically.`}
    </AlertMessage>
  );
};

const SelectionNote = (props: { title: string; body: string }) => (
  <Box borderWidth="1px" borderColor="border.subtle" borderRadius="lg" bg="bg.subtle" px="lg" py="md">
    <Stack gap="2xs">
      <Text textStyle="label/M/medium">{props.title}</Text>
      <Text textStyle="paragraph/S/regular" color="fg.muted" maxW="64ch">
        {props.body}
      </Text>
    </Stack>
  </Box>
);

const ProfileUsageNote = (props: { profile: AgentProfile; lead: string; future: string }) => (
  <SelectionNote
    title={`Using ${props.profile.name}`}
    body={`${props.lead} use this profile: ${profileSummary(props.profile)}. If you change ${props.profile.name} later, ${props.future} use the updated settings.`}
  />
);

interface ProfilesViewProps {
  profiles: AgentProfile[];
  availableHarnesses: Record<HarnessId, boolean>;
  editor: EditorState | null;
  draft: ProfileDraft;
  nameConflict: boolean;
  onAdd: () => void;
  onEdit: (profile: AgentProfile) => void;
  onRemove: (profileId: string) => void;
  onDraftChange: (draft: ProfileDraft) => void;
  onCancel: () => void;
  onSave: () => void;
}

const ProfilesView = (props: ProfilesViewProps) => {
  const { profiles, availableHarnesses, editor, draft, nameConflict } = props;
  const trimmedName = draft.name.trim();
  const canSave = trimmedName.length > 0 && !nameConflict;
  const editingProfile =
    editor?.mode === "edit" ? profiles.find((profile) => profile.id === editor.profileId) : undefined;
  const harnessOptions = harnessOptionsFor(availableHarnesses);
  let editorDescription = "Update this profile.";
  if (editor?.mode === "add") {
    editorDescription = "Name the profile and choose the harness, model and run options it should use.";
  } else if (editingProfile) {
    editorDescription = `Update ${editingProfile.name}. Features that use this profile pick up changes for future runs.`;
  }

  return (
    <SettingsPage
      title="Agent profiles"
      description="Named harness and model choices for features that run an agent for you. Saved on this device."
    >
      <SettingsGroup
        title="Saved profiles"
        description="Choose a profile wherever a feature asks which harness and model to use."
        actions={
          <Button size="sm" variant="outline" onClick={props.onAdd}>
            <Plus />
            Add profile
          </Button>
        }
      >
        {profiles.map((profile) => {
          const unavailable = !availableHarnesses[profile.harnessId];
          const harnessName = HARNESSES[profile.harnessId].name;
          return (
            <SettingsRow
              key={profile.id}
              wide
              label={
                <Flex as="span" display="inline-flex" align="center" gap="xs" wrap="wrap">
                  <Box as="span">{profile.name}</Box>
                  {unavailable ? (
                    <Badge colorPalette="orange" variant="subtle">
                      Unavailable
                    </Badge>
                  ) : null}
                </Flex>
              }
              description={
                unavailable ? (
                  <>
                    {profileSummary(profile)}
                    <Box as="span" display="block" color="fg.warning">
                      {harnessName} is unavailable on this device. Features that select this profile will ask you to
                      choose another.
                    </Box>
                  </>
                ) : (
                  profileSummary(profile)
                )
              }
            >
              <HStack gap="xs">
                <Button size="sm" variant="outline" onClick={() => props.onEdit(profile)}>
                  Edit
                </Button>
                <Button size="sm" variant="ghost" onClick={() => props.onRemove(profile.id)}>
                  Remove
                </Button>
              </HStack>
            </SettingsRow>
          );
        })}
        {profiles.length === 0 ? (
          <Box py="lg" borderTopWidth="1px" borderColor="border.subtle">
            <Stack gap="2xs">
              <Text textStyle="label/M/medium">No saved profiles</Text>
              <Text textStyle="paragraph/S/regular" color="fg.muted">
                Add a profile to reuse a harness, model and reasoning effort across features.
              </Text>
            </Stack>
          </Box>
        ) : null}
      </SettingsGroup>
      {editor ? (
        <>
          <SettingsGroup
            title={editor.mode === "add" ? "New profile" : "Edit profile"}
            description={editorDescription}
            actions={
              <HStack gap="xs">
                <Button size="sm" variant="ghost" onClick={props.onCancel}>
                  Cancel
                </Button>
                <Button size="sm" variant="primary" disabled={!canSave} onClick={props.onSave}>
                  Save profile
                </Button>
              </HStack>
            }
          >
            <SettingsRow label="Name" description="Shown in feature model menus. Up to 40 characters." wide>
              {(control) => (
                <Box minW="0" maxW="full" w="52">
                  <Input
                    {...control}
                    size="sm"
                    value={draft.name}
                    maxLength={40}
                    placeholder="e.g. Fast triage"
                    onChange={(event) => props.onDraftChange({ ...draft, name: event.target.value })}
                  />
                </Box>
              )}
            </SettingsRow>
            <HarnessModelPicker
              label="Model"
              description="The harness and model this profile runs."
              variant="settings"
              harnesses={harnessOptions}
              models={[...MODELS_BY_HARNESS[draft.harnessId]]}
              harnessId={draft.harnessId}
              model={draft.model}
              onHarnessChange={(id) => props.onDraftChange(changeHarness(draft, id as HarnessId))}
              onModelChange={(id) => props.onDraftChange({ ...draft, model: id })}
            />
            <HarnessParamEditor
              variant="settings"
              schema={REASONING_EFFORT_SCHEMA}
              defaults={REASONING_DEFAULTS}
              overrides={draft.overrides}
              onOverridesChange={(overrides) => props.onDraftChange({ ...draft, overrides })}
            />
          </SettingsGroup>
          {nameConflict ? (
            <AlertMessage
              status="error"
              compact
              dismissible={false}
              title={`A profile named "${trimmedName}" already exists. Choose another name.`}
            />
          ) : null}
        </>
      ) : null}
    </SettingsPage>
  );
};

interface SuggestionsViewProps {
  profiles: AgentProfile[];
  availableHarnesses: Record<HarnessId, boolean>;
  suggestReplies: boolean;
  onSuggestRepliesChange: (value: boolean) => void;
  suggestionChoice: string;
  onSuggestionChoiceChange: (value: string) => void;
  customSelection: CustomSuggestion;
  onCustomSelectionChange: (value: CustomSuggestion) => void;
  onManageProfiles: () => void;
}

const SuggestionsView = (props: SuggestionsViewProps) => {
  const { profiles, availableHarnesses, suggestReplies, suggestionChoice, customSelection } = props;
  const harnessOptions = harnessOptionsFor(availableHarnesses);
  const selectedProfile = isProfileChoice(suggestionChoice)
    ? profiles.find((profile) => profile.id === profileIdFromChoice(suggestionChoice))
    : undefined;
  const unavailable = selectedProfile ? !availableHarnesses[selectedProfile.harnessId] : false;
  const customSelected = suggestionChoice === "custom";

  return (
    <SettingsPage
      title="Chat input suggestions"
      description="Control how suggested replies are written above the chat message box."
    >
      <SettingsGroup
        title="Suggestions"
        description="Help people reply faster from the chat input."
        actions={
          <Button size="sm" variant="outline" onClick={props.onManageProfiles}>
            Manage profiles
          </Button>
        }
      >
        <SettingsField
          field={{
            id: "suggest-replies",
            type: "boolean",
            label: "Suggest replies",
            description: "Show suggested replies above the chat input.",
            value: suggestReplies,
            onChange: props.onSuggestRepliesChange,
          }}
        />
        <SettingsField
          field={{
            id: "suggestion-model",
            type: "selection",
            label: "Suggestion model",
            description: "The harness and model used to write suggested replies.",
            value: suggestionChoice,
            options: suggestionOptions(profiles),
            onChange: props.onSuggestionChoiceChange,
            disabled: !suggestReplies,
          }}
        />
      </SettingsGroup>
      {suggestReplies && selectedProfile ? (
        <>
          {unavailable ? <UnavailableProfileWarning profile={selectedProfile} context="suggestions" /> : null}
          <ProfileUsageNote profile={selectedProfile} lead="Later suggested replies" future="future suggestions" />
        </>
      ) : null}
      {suggestReplies && customSelected ? (
        <SettingsGroup
          title="Custom harness and model"
          description="Used for suggested replies while Custom is selected."
        >
          <HarnessModelPicker
            label="Model"
            description="The harness and model used to write suggested replies."
            variant="settings"
            harnesses={harnessOptions}
            models={[...MODELS_BY_HARNESS[customSelection.harnessId]]}
            harnessId={customSelection.harnessId}
            model={customSelection.model}
            onHarnessChange={(id) => props.onCustomSelectionChange(changeHarness(customSelection, id as HarnessId))}
            onModelChange={(id) => props.onCustomSelectionChange({ ...customSelection, model: id })}
          />
          <HarnessParamEditor
            variant="settings"
            schema={REASONING_EFFORT_SCHEMA}
            defaults={REASONING_DEFAULTS}
            overrides={customSelection.overrides}
            onOverridesChange={(overrides) => props.onCustomSelectionChange({ ...customSelection, overrides })}
          />
        </SettingsGroup>
      ) : null}
    </SettingsPage>
  );
};

interface ReviewerViewProps {
  profiles: AgentProfile[];
  availableHarnesses: Record<HarnessId, boolean>;
  adversarialReview: boolean;
  onAdversarialReviewChange: (value: boolean) => void;
  reviewerChoice: string;
  onReviewerChoiceChange: (value: string) => void;
  customSelection: HarnessModelSelection;
  onCustomSelectionChange: (value: HarnessModelSelection) => void;
  onManageProfiles: () => void;
}

const ReviewerView = (props: ReviewerViewProps) => {
  const { profiles, availableHarnesses, adversarialReview, reviewerChoice, customSelection } = props;
  const harnessOptions = harnessOptionsFor(availableHarnesses);
  const selectedProfile = isProfileChoice(reviewerChoice)
    ? profiles.find((profile) => profile.id === profileIdFromChoice(reviewerChoice))
    : undefined;
  const unavailable = selectedProfile ? !availableHarnesses[selectedProfile.harnessId] : false;

  return (
    <SettingsPage title="Workflow & automation" description="Project Planner automation that runs an agent for you.">
      <SettingsGroup
        title="Review agents"
        description="Choose how changes are reviewed before they are marked ready."
        actions={
          <Button size="sm" variant="outline" onClick={props.onManageProfiles}>
            Manage profiles
          </Button>
        }
      >
        <SettingsField
          field={{
            id: "adversarial-review",
            type: "boolean",
            label: "Adversarial review",
            description: "Ask an independent agent to review changes before they are marked ready.",
            value: adversarialReview,
            onChange: props.onAdversarialReviewChange,
          }}
        />
        <SettingsField
          field={{
            id: "reviewer-model",
            type: "selection",
            label: "Reviewer model",
            description: "The harness and model the adversarial reviewer uses.",
            value: reviewerChoice,
            options: reviewerOptions(profiles),
            onChange: props.onReviewerChoiceChange,
            disabled: !adversarialReview,
          }}
        />
      </SettingsGroup>
      {adversarialReview && selectedProfile ? (
        <>
          {unavailable ? <UnavailableProfileWarning profile={selectedProfile} context="reviewer" /> : null}
          <ProfileUsageNote profile={selectedProfile} lead="Adversarial reviews" future="future reviews" />
        </>
      ) : null}
      {adversarialReview && reviewerChoice === "runtime-default" ? (
        <SelectionNote
          title="Using Runtime default"
          body="Adversarial reviews use the Runtime default harness and model. Pick a saved profile or Custom harness and model to choose a specific reviewer."
        />
      ) : null}
      {adversarialReview && reviewerChoice === "custom" ? (
        <SettingsGroup
          title="Custom harness and model"
          description="Used for adversarial reviews while Custom is selected."
        >
          <HarnessModelPicker
            label="Model"
            description="The harness and model the adversarial reviewer uses."
            variant="settings"
            harnesses={harnessOptions}
            models={[...MODELS_BY_HARNESS[customSelection.harnessId]]}
            harnessId={customSelection.harnessId}
            model={customSelection.model}
            onHarnessChange={(id) => props.onCustomSelectionChange(changeHarness(customSelection, id as HarnessId))}
            onModelChange={(id) => props.onCustomSelectionChange({ ...customSelection, model: id })}
          />
        </SettingsGroup>
      ) : null}
    </SettingsPage>
  );
};

export const AgentProfilesFlow = () => {
  const [view, setView] = useState<View>("profiles");
  const [claudeAvailable, setClaudeAvailable] = useState(true);
  const [profiles, setProfiles] = useState<AgentProfile[]>(INITIAL_PROFILES);
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [draft, setDraft] = useState<ProfileDraft>(() => ({
    name: "",
    ...defaultHarnessSelection(),
    overrides: {},
  }));
  const nextProfileNumber = useRef(3);

  const [suggestReplies, setSuggestReplies] = useState(true);
  const [suggestionChoice, setSuggestionChoice] = useState(profileChoice("light-haiku"));
  const [customSuggestion, setCustomSuggestion] = useState<CustomSuggestion>(() => ({
    ...defaultHarnessSelection(),
    overrides: {},
  }));

  const [adversarialReview, setAdversarialReview] = useState(true);
  const [reviewerChoice, setReviewerChoice] = useState(profileChoice("review-opus"));
  const [customReviewer, setCustomReviewer] = useState<HarnessModelSelection>(() => defaultHarnessSelection());

  const availableHarnesses: Record<HarnessId, boolean> = {
    "claude-code": claudeAvailable,
    codex: true,
  };

  const trimmedDraftName = draft.name.trim();
  const nameConflict =
    trimmedDraftName.length > 0 &&
    profiles.some(
      (profile) =>
        profile.name.trim().toLowerCase() === trimmedDraftName.toLowerCase() &&
        !(editor?.mode === "edit" && profile.id === editor.profileId),
    );

  const openAddEditor = () => {
    setDraft({ name: "", ...defaultHarnessSelection(), overrides: {} });
    setEditor({ mode: "add" });
  };

  const openEditEditor = (profile: AgentProfile) => {
    setDraft({
      name: profile.name,
      harnessId: profile.harnessId,
      model: profile.model,
      overrides: { ...profile.overrides },
    });
    setEditor({ mode: "edit", profileId: profile.id });
  };

  const saveDraft = () => {
    if (!editor || trimmedDraftName.length === 0 || nameConflict) return;
    if (editor.mode === "add") {
      const profile: AgentProfile = {
        id: `profile-${nextProfileNumber.current++}`,
        name: trimmedDraftName,
        harnessId: draft.harnessId,
        model: draft.model,
        overrides: { ...draft.overrides },
      };
      setProfiles((current) => [...current, profile]);
    } else {
      setProfiles((current) =>
        current.map((profile) =>
          profile.id === editor.profileId
            ? {
                ...profile,
                name: trimmedDraftName,
                harnessId: draft.harnessId,
                model: draft.model,
                overrides: { ...draft.overrides },
              }
            : profile,
        ),
      );
    }
    setEditor(null);
  };

  const removeProfile = (profileId: string) => {
    setProfiles((current) => current.filter((profile) => profile.id !== profileId));
    setEditor((current) => (current?.mode === "edit" && current.profileId === profileId ? null : current));
    setSuggestionChoice((current) => (current === profileChoice(profileId) ? "custom" : current));
    setReviewerChoice((current) => (current === profileChoice(profileId) ? "runtime-default" : current));
  };

  return (
    <Stack h="full" minH="0" gap="0" bg="bg" color="fg">
      <PrototypeToolbar
        view={view}
        onViewChange={setView}
        claudeAvailable={claudeAvailable}
        onClaudeAvailableChange={setClaudeAvailable}
      />
      <Box flex="1" minH="0" minW="0">
        {view === "profiles" ? (
          <ProfilesView
            profiles={profiles}
            availableHarnesses={availableHarnesses}
            editor={editor}
            draft={draft}
            nameConflict={nameConflict}
            onAdd={openAddEditor}
            onEdit={openEditEditor}
            onRemove={removeProfile}
            onDraftChange={setDraft}
            onCancel={() => setEditor(null)}
            onSave={saveDraft}
          />
        ) : null}
        {view === "suggestions" ? (
          <SuggestionsView
            profiles={profiles}
            availableHarnesses={availableHarnesses}
            suggestReplies={suggestReplies}
            onSuggestRepliesChange={setSuggestReplies}
            suggestionChoice={suggestionChoice}
            onSuggestionChoiceChange={setSuggestionChoice}
            customSelection={customSuggestion}
            onCustomSelectionChange={setCustomSuggestion}
            onManageProfiles={() => setView("profiles")}
          />
        ) : null}
        {view === "reviewer" ? (
          <ReviewerView
            profiles={profiles}
            availableHarnesses={availableHarnesses}
            adversarialReview={adversarialReview}
            onAdversarialReviewChange={setAdversarialReview}
            reviewerChoice={reviewerChoice}
            onReviewerChoiceChange={setReviewerChoice}
            customSelection={customReviewer}
            onCustomSelectionChange={setCustomReviewer}
            onManageProfiles={() => setView("profiles")}
          />
        ) : null}
      </Box>
    </Stack>
  );
};
