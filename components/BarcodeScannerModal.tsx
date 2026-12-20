import { useRef, useState } from "react";
import { Modal, View, Pressable, ActivityIndicator, Alert, Linking } from "react-native";
import { CameraView, useCameraPermissions, type BarcodeType } from "expo-camera";
import { X, ScanLine } from "lucide-react-native";
import { Text } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Caption } from "@/components/ui/typography";

const PRODUCT_BARCODE_TYPES: BarcodeType[] = ["ean13", "ean8", "upc_a", "upc_e"];

interface BarcodeScannerModalProps {
  visible: boolean;
  onClose: () => void;
  onScanned: (barcode: string) => void;
  title?: string;
}

export function BarcodeScannerModal({
  visible,
  onClose,
  onScanned,
  title = "Scan Barcode",
}: BarcodeScannerModalProps) {
  const [permission, requestPermission] = useCameraPermissions();
  const hasScanned = useRef(false);
  const [requesting, setRequesting] = useState(false);

  // iOS shows the system camera prompt only once. After a "Don't Allow" (or
  // when the camera is restricted, or the denial carried over from an earlier
  // install) requestPermission() resolves straight away with no prompt, so the
  // button has to send the user to Settings instead of silently doing nothing.
  const blocked = permission != null && !permission.granted && !permission.canAskAgain;

  const promptForSettings = () => {
    Alert.alert(
      "Camera access is off",
      "To scan barcodes, turn on Camera for Lenderoo in Settings.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Open Settings", onPress: () => Linking.openSettings() },
      ]
    );
  };

  const handleGrantPress = async () => {
    if (blocked) {
      promptForSettings();
      return;
    }
    setRequesting(true);
    try {
      const result = await requestPermission();
      if (!result.granted && !result.canAskAgain) promptForSettings();
    } catch {
      promptForSettings();
    } finally {
      setRequesting(false);
    }
  };

  const handleBarcodeScanned = ({ data, type }: { data: string; type?: string }) => {
    if (hasScanned.current) return;
    hasScanned.current = true;
    console.log("[barcode scanner] detected:", JSON.stringify({ type, data }));
    onScanned(data);
  };

  const handleClose = () => {
    hasScanned.current = false;
    onClose();
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={handleClose}
      onShow={() => {
        hasScanned.current = false;
      }}
    >
      <View className="flex-1 bg-black">
        {permission?.granted ? (
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: PRODUCT_BARCODE_TYPES }}
            onBarcodeScanned={handleBarcodeScanned}
          >
            <View className="flex-1 justify-between p-6">
              <View className="flex-row items-center justify-between">
                <Text className="text-white font-bold text-lg">{title}</Text>
                <Button variant="ghost" size="icon" onPress={handleClose}>
                  <X size={24} color="#fff" />
                </Button>
              </View>

              {/* The frame the caption talks about: wide, like a product barcode. */}
              <View className="flex-1 items-center justify-center">
                <View
                  pointerEvents="none"
                  accessibilityElementsHidden
                  importantForAccessibility="no-hide-descendants"
                  style={{
                    width: "85%",
                    maxWidth: 360,
                    aspectRatio: 1.8,
                    borderWidth: 3,
                    borderColor: "#fff",
                    borderRadius: 20,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <ScanLine size={40} color="rgba(255,255,255,0.7)" />
                </View>
              </View>

              <View className="items-center gap-3">
                <Caption className="text-white text-center">
                  Line up the barcode within the frame
                </Caption>
              </View>
            </View>
          </CameraView>
        ) : (
          <View className="flex-1 items-center justify-center gap-4 p-6">
            {permission === null ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <>
                <Text className="text-white text-center">
                  {blocked
                    ? "Camera access is turned off for Lenderoo. Turn it on in Settings to scan barcodes."
                    : "Camera access is needed to scan barcodes."}
                </Text>
                <Button onPress={handleGrantPress} disabled={requesting}>
                  <Text>{blocked ? "Open Settings" : "Grant Camera Access"}</Text>
                </Button>
                <Pressable onPress={handleClose}>
                  <Caption className="text-white underline">Cancel</Caption>
                </Pressable>
              </>
            )}
          </View>
        )}
      </View>
    </Modal>
  );
}
