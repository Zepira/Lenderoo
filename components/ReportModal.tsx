import { useState } from "react";
import { Modal, Pressable as RNPressable, View } from "react-native";
import { KeyboardAwareScrollView } from "react-native-keyboard-aware-scroll-view";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X } from "lucide-react-native";
import { Pressable } from "@/components/ui/pressable";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Text } from "@/components/ui/text";
import { Textarea } from "@/components/ui/textarea";
import { BodyStrong, Caption } from "@/components/ui/typography";
import { useThemeContext } from "@/contexts/ThemeContext";
import { useBlockUser } from "@/hooks/useBlockUser";
import { reportContent } from "@/lib/services/safety";
import {
  MAX_REPORT_DETAILS,
  REPORT_REASONS,
  reportError,
  reportTitle,
  reportedPerson,
  type ReportReason,
  type ReportTarget,
} from "@/lib/safety";
import { THEME } from "@/lib/theme";
import * as toast from "@/lib/toast";

interface ReportModalProps {
  target: ReportTarget | null;
  onClose: () => void;
  /** Called after the person behind the content was blocked from here. */
  onBlocked?: () => void;
}

/**
 * Report a person or an item (migration 055). Reports go to Lenderoo's
 * moderators, who are pushed straight away; the reporter can block the
 * person in the same step.
 */
export function ReportModal({ target, onClose, onBlocked }: ReportModalProps) {
  const insets = useSafeAreaInsets();
  const { activeTheme } = useThemeContext();
  const theme = activeTheme === "dark" ? THEME.dark : THEME.light;
  const { block } = useBlockUser();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [alsoBlock, setAlsoBlock] = useState(false);
  const [sending, setSending] = useState(false);
  const [tried, setTried] = useState(false);

  const reset = () => {
    setReason(null);
    setDetails("");
    setAlsoBlock(false);
    setTried(false);
  };
  const close = () => {
    if (sending) return;
    reset();
    onClose();
  };

  const error = reportError(reason, details);
  const person = target ? reportedPerson(target) : null;

  const send = async () => {
    setTried(true);
    if (!target || error || !reason || !person) return;
    setSending(true);
    try {
      await reportContent(target, reason, details);
      const blocked = alsoBlock ? await block(person, { confirm: false }) : false;
      toast.success("Thanks for reporting. We'll look at it within 24 hours.");
      reset();
      onClose();
      if (blocked) onBlocked?.();
    } catch (e: any) {
      toast.error(e?.message || "Couldn't send the report. Try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal visible={!!target} transparent animationType="slide" onRequestClose={close}>
      {/* KeyboardAwareScrollView, not KeyboardAvoidingView: see FeedbackModal. */}
      <KeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ flexGrow: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.5)" }}
        keyboardShouldPersistTaps="handled"
        extraScrollHeight={24}
      >
        <RNPressable accessibilityLabel="Close" onPress={close} style={{ flex: 1 }} />
        <View className="bg-background rounded-t-3xl p-6" style={{ paddingBottom: insets.bottom + 24 }}>
          <View className="flex-row items-center justify-between mb-2">
            <Text variant="h3" className="font-bold flex-1" numberOfLines={1}>
              {target ? reportTitle(target) : "Report"}
            </Text>
            <Button variant="ghost" size="icon" onPress={close} disabled={sending} accessibilityLabel="Close">
              <X size={24} color={theme.foreground} />
            </Button>
          </View>
          <Caption className="mb-4">
            Your report goes to the Lenderoo team, not to {person?.name ?? "them"}. We review every report within 24
            hours and remove anything that breaks our terms.
          </Caption>

          <BodyStrong className="mb-2">What's wrong?</BodyStrong>
          <View className="mb-4" accessibilityRole="radiogroup">
            {REPORT_REASONS.map((r) => {
              const selected = reason === r.key;
              return (
                <Pressable
                  key={r.key}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                  onPress={() => setReason(r.key)}
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    minHeight: 46,
                    paddingHorizontal: 12,
                    borderRadius: 12,
                    backgroundColor: pressed ? theme.muted : "transparent",
                  })}
                >
                  <View
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: 11,
                      borderWidth: 2,
                      borderColor: selected ? theme.primaryStrong : theme.border,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    {selected ? (
                      <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: theme.primaryStrong }} />
                    ) : null}
                  </View>
                  <Text style={{ fontSize: 15 }}>{r.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <Textarea
            value={details}
            onChangeText={setDetails}
            placeholder={reason === "other" ? "Tell us what's wrong" : "Anything else we should know? (optional)"}
            numberOfLines={3}
            maxLength={MAX_REPORT_DETAILS}
            editable={!sending}
            className="min-h-[80px] mb-3"
          />

          {person ? (
            <Pressable
              onPress={() => setAlsoBlock((v) => !v)}
              style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44, marginBottom: 8 }}
            >
              <Checkbox checked={alsoBlock} onCheckedChange={setAlsoBlock} disabled={sending} />
              <View className="flex-1">
                <Text style={{ fontSize: 15 }}>Also block {person.name}</Text>
                <Caption>You'll stop being friends and they won't be able to find you.</Caption>
              </View>
            </Pressable>
          ) : null}

          {tried && error ? (
            <Text className="mb-2" style={{ color: theme.destructive, fontSize: 14 }}>
              {error}
            </Text>
          ) : null}

          <Button onPress={send} disabled={sending}>
            <Text>{sending ? "Sending…" : "Send report"}</Text>
          </Button>
        </View>
      </KeyboardAwareScrollView>
    </Modal>
  );
}
