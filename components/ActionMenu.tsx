import { Modal, Pressable as RNPressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { LucideIcon } from "lucide-react-native";
import { Pressable } from "@/components/ui/pressable";
import { Text } from "@/components/ui/text";
import { useThemeContext } from "@/contexts/ThemeContext";
import { THEME } from "@/lib/theme";

export interface ActionMenuOption {
  label: string;
  icon?: LucideIcon;
  destructive?: boolean;
  onPress: () => void;
}

interface ActionMenuProps {
  visible: boolean;
  title?: string;
  options: ActionMenuOption[];
  onClose: () => void;
}

/**
 * A bottom sheet of actions (the "⋯" menus). Works the same on both
 * platforms; Android's Alert can only hold three buttons.
 */
export function ActionMenu({ visible, title, options, onClose }: ActionMenuProps) {
  const insets = useSafeAreaInsets();
  const { activeTheme } = useThemeContext();
  const theme = activeTheme === "dark" ? THEME.dark : THEME.light;

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <RNPressable
        accessibilityLabel="Close menu"
        onPress={onClose}
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.45)" }}
      />
      <View
        className="bg-background rounded-t-3xl px-4 pt-3"
        style={{ paddingBottom: insets.bottom + 12 }}
      >
        <View
          style={{ alignSelf: "center", width: 36, height: 4, borderRadius: 2, backgroundColor: theme.border, marginBottom: 8 }}
        />
        {title ? (
          <Text className="text-muted-foreground text-center font-sans-medium mb-2" style={{ fontSize: 13 }}>
            {title}
          </Text>
        ) : null}
        {options.map((opt) => {
          const Icon = opt.icon;
          const color = opt.destructive ? theme.destructive : theme.foreground;
          return (
            <Pressable
              key={opt.label}
              accessibilityRole="button"
              onPress={() => {
                onClose();
                // Let the sheet close before an Alert or another modal opens.
                setTimeout(opt.onPress, 250);
              }}
              style={({ pressed }) => ({
                flexDirection: "row",
                alignItems: "center",
                gap: 14,
                minHeight: 52,
                paddingHorizontal: 12,
                borderRadius: 14,
                backgroundColor: pressed ? theme.muted : "transparent",
              })}
            >
              {Icon ? <Icon size={20} color={color} /> : null}
              <Text className="font-sans-medium" style={{ fontSize: 16, color }}>
                {opt.label}
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          style={({ pressed }) => ({
            minHeight: 52,
            marginTop: 4,
            borderRadius: 14,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: pressed ? theme.border : theme.muted,
          })}
        >
          <Text className="font-sans-bold" style={{ fontSize: 16 }}>
            Cancel
          </Text>
        </Pressable>
      </View>
    </Modal>
  );
}
