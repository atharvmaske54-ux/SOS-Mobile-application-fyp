import React, { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  Keyboard,
  KeyboardAvoidingView,
  Alert,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import * as Location from "expo-location";
import { FontAwesome5 } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useTheme, useThemedStyles } from "../hooks/useTheme";
import { apiRequest } from "../services/api";
import { openDialer } from "../services/sosCallService";
import {
  fontSize,
  fontWeight,
  Palette,
  radius,
  Shadows,
  spacing,
} from "../constants/theme";

export type ChatMessage = {
  id: string;
  sender: "user" | "ai";
  title?: string;
  text: string;
  timestamp: string;
  isFallback?: boolean;
  aiProvider?: "gemini" | "fallback";
  actions?: { label: string; action: string }[];
};

type ChatApiResponse = {
  success: boolean;
  source?: string;
  aiProvider?: "gemini" | "fallback";
  isFallback?: boolean;
  fallbackReason?: string;
  title?: string;
  reply?: string;
  actions?: { label: string; action: string }[];
};

const FALLBACK_REASON_LABEL: Record<string, string> = {
  missing_api_key: "Offline Fallback (AI service not configured)",
  rate_limited: "Offline Fallback (Rate limited)",
  api_error: "Offline Fallback (AI service error)",
  timeout: "Offline Fallback (Request timed out)",
  network_error: "Offline Fallback (Network unavailable)",
  empty_response: "Offline Fallback (Empty AI response)",
};

let chatMessageCounter = 0;
function nextMessageId(prefix: string): string {
  chatMessageCounter += 1;
  return `${prefix}-${chatMessageCounter}`;
}

export default function AIChatbotFloating() {
  const router = useRouter();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const [isOpen, setIsOpen] = useState(false);
  // Android: a pop-up (Modal) window is not pushed up by the keyboard on Android 15
  // (edge-to-edge), so the keyboard covered the typing box. We measure how much of the
  // chat the keyboard really covers and lift the chat by that much. On phones that already
  // resize the window by themselves, the measured overlap is 0, so nothing moves twice.
  const [keyboardOverlap, setKeyboardOverlap] = useState(0);
  const backdropRef = useRef<View>(null);
  useEffect(() => {
    if (Platform.OS !== "android") return;
    const show = Keyboard.addListener("keyboardDidShow", (e) => {
      backdropRef.current?.measureInWindow((_x, y, _w, h) => {
        setKeyboardOverlap(
          Math.max(0, Math.round(y + h - e.endCoordinates.screenY)),
        );
      });
    });
    const hide = Keyboard.addListener("keyboardDidHide", () =>
      setKeyboardOverlap(0),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const [inputMsg, setInputMsg] = useState("");
  const [loading, setLoading] = useState(false);
  const [providerLabel, setProviderLabel] =
    useState<string>("Safety Assistant");

  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "msg-welcome",
      sender: "ai",
      text: "Hi! Ask me about area safety, SOS, fake calls or safe travel tips.",
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
      actions: [
        { label: "Open Safety Map", action: "open_map" },
        { label: "How to trigger SOS?", action: "sos_info" },
        { label: "Legal Rights & Helplines", action: "legal_info" },
      ],
    },
  ]);

  const scrollViewRef = useRef<ScrollView>(null);
  const [pulseAnim] = useState(() => new Animated.Value(1));

  useEffect(() => {
    const anim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.07,
          duration: 1400,
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 1400,
          useNativeDriver: true,
        }),
      ]),
    );
    anim.start();
    return () => anim.stop();
  }, [pulseAnim]);

  useEffect(() => {
    if (isOpen) {
      setTimeout(() => {
        scrollViewRef.current?.scrollToEnd({ animated: true });
      }, 150);
    }
  }, [messages, isOpen]);

  const readOptionalCoords = async (): Promise<{
    latitude?: number;
    longitude?: number;
  }> => {
    try {
      const perm = await Location.getForegroundPermissionsAsync();
      if (!perm.granted) return {};
      const last = await Location.getLastKnownPositionAsync();
      if (last?.coords) {
        return {
          latitude: last.coords.latitude,
          longitude: last.coords.longitude,
        };
      }
    } catch {}
    return {};
  };

  const handleSend = async (textToSend?: string) => {
    const text = (textToSend || inputMsg).trim();
    if (!text || loading) return;

    const userMsg: ChatMessage = {
      id: nextMessageId("usr"),
      sender: "user",
      text,
      timestamp: new Date().toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
      }),
    };

    setMessages((prev) => [...prev, userMsg]);
    if (!textToSend) setInputMsg("");
    setLoading(true);

    try {
      const coords = await readOptionalCoords();
      const res = await apiRequest<ChatApiResponse>("/risk/chat", {
        method: "POST",
        body: {
          message: text,
          ...coords,
        },
      });

      if (res.ok) {
        const isFallback =
          res.data.isFallback === true || res.data.aiProvider === "fallback";
        const reasonText = res.data.fallbackReason
          ? FALLBACK_REASON_LABEL[res.data.fallbackReason]
          : undefined;
        setProviderLabel(
          isFallback ? reasonText || "Offline Fallback" : "Online",
        );
        const aiMsg: ChatMessage = {
          id: nextMessageId("ai"),
          sender: "ai",
          title: undefined,
          text: res.data.reply || "I am here to assist with your safety.",
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          isFallback,
          aiProvider: res.data.aiProvider,
          actions: res.data.actions || [],
        };
        setMessages((prev) => [...prev, aiMsg]);
        return;
      }

      throw new Error(res.error);
    } catch {
      setProviderLabel("Offline Fallback");
      const lower = text.toLowerCase();
      let replyText =
        "Unable to reach the GuardianX server right now. This is an offline fallback: you can open SOS, Check-In Timer, Fake Call, or call 112 directly.";
      let actions: { label: string; action: string }[] = [
        { label: "Trigger SOS", action: "sos" },
        { label: "Safety Check-In", action: "start_companion" },
      ];

      if (
        lower.includes("risk") ||
        lower.includes("safe") ||
        lower.includes("map")
      ) {
        replyText =
          "Offline fallback: open the Safety Map to view saved risk zones or plan a route.";
        actions = [{ label: "Open Safety Map", action: "open_map" }];
      } else if (
        lower.includes("sos") ||
        lower.includes("emergency") ||
        lower.includes("help")
      ) {
        replyText =
          "Emergency Fallback:\n1. Open the SOS tab and hold for 3 seconds (or tap SOS on Home).\n2. Use Fake Call to disengage safely.\n3. Dial 112 (Emergency) or 1091 (Women Helpline).";
        actions = [
          { label: "Trigger SOS", action: "sos" },
          { label: "Call 112", action: "call_112" },
        ];
      } else if (lower.includes("legal") || lower.includes("right")) {
        replyText =
          "Offline fallback — Legal Rights:\n• Zero FIR: File a police complaint at any police station.\n• Helplines: 112 (National Emergency), 1091 (Women Helpline).";
        actions = [{ label: "Call 1091 Helpline", action: "call_1091" }];
      }

      setMessages((prev) => [
        ...prev,
        {
          id: nextMessageId("ai-fallback"),
          sender: "ai",
          title: undefined,
          text: replyText,
          timestamp: new Date().toLocaleTimeString([], {
            hour: "2-digit",
            minute: "2-digit",
          }),
          isFallback: true,
          aiProvider: "fallback",
          actions,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  const handleActionClick = (act: string) => {
    switch (act) {
      case "sos":
      case "sos_info":
        setIsOpen(false);
        router.push("/(tabs)/sos");
        break;
      case "fake_call":
        setIsOpen(false);
        router.push("/fake-call");
        break;
      case "open_map":
      case "check_risk":
        setIsOpen(false);
        router.push("/(tabs)/map");
        break;
      case "start_companion":
        setIsOpen(false);
        router.push("/check-in");
        break;
      case "start_journey":
        setIsOpen(false);
        router.push("/journey");
        break;
      case "contacts":
        setIsOpen(false);
        router.push("/contacts");
        break;
      case "call_112":
        void openDialer("112").then((problem) => problem && Alert.alert("Call not made", problem));
        break;
      case "call_100":
        void openDialer("100").then((problem) => problem && Alert.alert("Call not made", problem));
        break;
      case "call_1091":
        void openDialer("1091").then((problem) => problem && Alert.alert("Call not made", problem));
        break;
      case "legal_info":
        void handleSend("Tell me about legal rights and emergency helplines");
        break;
      default:
        void handleSend("What safety tools are available in GuardianX?");
        break;
    }
  };

  return (
    <>
      <View style={styles.floatingContainer} pointerEvents="box-none">
        <Animated.View style={{ transform: [{ scale: pulseAnim }] }}>
          <TouchableOpacity
            style={styles.floatingButton}
            onPress={() => setIsOpen(true)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel="Open GuardianX Safety Assistant"
          >
            <FontAwesome5 name="robot" size={22} color={colors.white} />
            <View style={styles.onlineBadge} />
          </TouchableOpacity>
        </Animated.View>
      </View>

      <Modal
        visible={isOpen}
        animationType="slide"
        transparent
        onRequestClose={() => setIsOpen(false)}
      >
        {/* Plain View wrapper so we can measure where the chat sits on screen (see keyboardOverlap). */}
        <View ref={backdropRef} collapsable={false} style={{ flex: 1 }}>
          <KeyboardAvoidingView
            style={[styles.modalBackdrop, { paddingBottom: keyboardOverlap }]}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <View
              style={[
                styles.chatWindow,
                keyboardOverlap > 0 && { height: "92%" },
              ]}
            >
              <View style={styles.chatHeader}>
                <View style={styles.headerLeft}>
                  <View style={styles.headerIcon}>
                    <FontAwesome5
                      name="shield-alt"
                      size={16}
                      color={colors.white}
                    />
                  </View>
                  <View>
                    <Text style={styles.headerTitle}>
                      GuardianX Safety Assistant
                    </Text>
                    <View style={styles.statusRow}>
                      <View
                        style={[
                          styles.headerOnlineDot,
                          {
                            backgroundColor: providerLabel.startsWith(
                              "Offline Fallback",
                            )
                              ? colors.medium
                              : colors.safe,
                          },
                        ]}
                      />
                      <Text style={styles.headerSubtitle}>{providerLabel}</Text>
                    </View>
                  </View>
                </View>

                <TouchableOpacity
                  style={styles.closeBtn}
                  onPress={() => setIsOpen(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Close safety assistant"
                >
                  <FontAwesome5
                    name="times"
                    size={16}
                    color={colors.textSecondary}
                  />
                </TouchableOpacity>
              </View>

              <View style={styles.quickChipsBar}>
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ gap: 6 }}
                >
                  <TouchableOpacity
                    style={styles.chipBtn}
                    onPress={() => void handleSend("Is my current area safe?")}
                  >
                    <Text style={styles.chipText}>Area Safety</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.chipBtn}
                    onPress={() =>
                      void handleSend("How do I trigger emergency SOS?")
                    }
                  >
                    <Text style={styles.chipText}>Emergency SOS</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.chipBtn}
                    onPress={() =>
                      void handleSend(
                        "Legal rights and emergency helpline numbers",
                      )
                    }
                  >
                    <Text style={styles.chipText}>Legal & Helplines</Text>
                  </TouchableOpacity>
                </ScrollView>
              </View>

              <ScrollView
                ref={scrollViewRef}
                style={styles.messagesScroll}
                contentContainerStyle={{
                  padding: spacing.md,
                  paddingBottom: spacing.xl,
                }}
              >
                {messages.map((msg) => (
                  <View
                    key={msg.id}
                    style={[
                      styles.msgWrapper,
                      msg.sender === "user"
                        ? styles.userMsgWrapper
                        : styles.aiMsgWrapper,
                    ]}
                  >
                    <View
                      style={[
                        styles.msgBubble,
                        msg.sender === "user"
                          ? styles.userBubble
                          : styles.aiBubble,
                      ]}
                    >
                      {msg.title ? (
                        <Text
                          style={[
                            styles.msgTitle,
                            msg.isFallback && { color: colors.medium },
                          ]}
                        >
                          {msg.title}
                        </Text>
                      ) : null}
                      <Text
                        style={[
                          styles.msgText,
                          msg.sender === "user" && styles.userMsgText,
                        ]}
                      >
                        {msg.text}
                      </Text>
                      <Text
                        style={[
                          styles.msgTime,
                          msg.sender === "user" && {
                            color: "rgba(255,255,255,0.75)",
                          },
                        ]}
                      >
                        {msg.timestamp}
                      </Text>

                      {msg.actions && msg.actions.length > 0 ? (
                        <View style={styles.actionsBox}>
                          {msg.actions.map((act, idx) => (
                            <TouchableOpacity
                              key={`${msg.id}-act-${idx}`}
                              style={styles.msgActionBtn}
                              onPress={() => handleActionClick(act.action)}
                            >
                              <Text style={styles.msgActionText}>
                                {act.label}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      ) : null}
                    </View>
                  </View>
                ))}

                {loading ? (
                  <View style={[styles.msgWrapper, styles.aiMsgWrapper]}>
                    <View
                      style={[
                        styles.msgBubble,
                        styles.aiBubble,
                        { flexDirection: "row", alignItems: "center", gap: 8 },
                      ]}
                    >
                      <ActivityIndicator size="small" color={colors.primary} />
                      <Text
                        style={{
                          color: colors.textSecondary,
                          fontSize: fontSize.small,
                        }}
                      >
                        Getting safety guidance…
                      </Text>
                    </View>
                  </View>
                ) : null}
              </ScrollView>

              <View style={styles.inputBar}>
                <TextInput
                  style={styles.textInput}
                  placeholder="Ask about safety, routes, or emergency help..."
                  placeholderTextColor={colors.textSecondary}
                  value={inputMsg}
                  onChangeText={setInputMsg}
                  onSubmitEditing={() => void handleSend()}
                  returnKeyType="send"
                />
                <TouchableOpacity
                  style={[
                    styles.sendBtn,
                    (!inputMsg.trim() || loading) && {
                      backgroundColor: colors.border,
                    },
                  ]}
                  onPress={() => void handleSend()}
                  disabled={!inputMsg.trim() || loading}
                  accessibilityRole="button"
                  accessibilityLabel="Send message"
                >
                  <FontAwesome5
                    name="paper-plane"
                    size={14}
                    color={colors.white}
                  />
                </TouchableOpacity>
              </View>
            </View>
          </KeyboardAvoidingView>
        </View>
      </Modal>
    </>
  );
}

const makeStyles = (c: Palette, s: Shadows) =>
  StyleSheet.create({
    floatingContainer: {
      position: "absolute",
      bottom: 78,
      right: 18,
      zIndex: 9999,
    },
    floatingButton: {
      width: 54,
      height: 54,
      borderRadius: 27,
      backgroundColor: c.primary,
      justifyContent: "center",
      alignItems: "center",
      ...s.primaryGlow,
    },
    onlineBadge: {
      position: "absolute",
      top: 2,
      right: 2,
      width: 12,
      height: 12,
      borderRadius: 6,
      backgroundColor: c.safe,
      borderWidth: 2,
      borderColor: c.card,
    },
    modalBackdrop: {
      flex: 1,
      backgroundColor: c.overlay,
      justifyContent: "flex-end",
    },
    chatWindow: {
      height: "78%",
      backgroundColor: c.background,
      borderTopLeftRadius: radius.xxl,
      borderTopRightRadius: radius.xxl,
      borderWidth: 1,
      borderColor: c.border,
      overflow: "hidden",
    },
    chatHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      padding: spacing.md,
      backgroundColor: c.card,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
    },
    headerLeft: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
    },
    headerIcon: {
      width: 34,
      height: 34,
      borderRadius: 17,
      backgroundColor: c.primary,
      justifyContent: "center",
      alignItems: "center",
    },
    headerTitle: {
      fontSize: fontSize.body,
      fontWeight: fontWeight.bold,
      color: c.text,
    },
    statusRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      marginTop: 2,
    },
    headerSubtitle: {
      fontSize: fontSize.caption,
      color: c.textSecondary,
    },
    headerOnlineDot: {
      width: 7,
      height: 7,
      borderRadius: 3.5,
    },
    closeBtn: {
      padding: spacing.xs,
    },
    quickChipsBar: {
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      borderBottomWidth: 1,
      borderBottomColor: c.border,
      backgroundColor: c.card,
    },
    chipBtn: {
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderRadius: radius.round,
      backgroundColor: c.primaryLight,
    },
    chipText: {
      fontSize: fontSize.caption,
      fontWeight: fontWeight.semibold,
      color: c.primary,
    },
    messagesScroll: {
      flex: 1,
    },
    msgWrapper: {
      marginBottom: spacing.sm,
      maxWidth: "86%",
    },
    userMsgWrapper: {
      alignSelf: "flex-end",
    },
    aiMsgWrapper: {
      alignSelf: "flex-start",
    },
    msgBubble: {
      padding: spacing.sm,
      borderRadius: radius.lg,
    },
    userBubble: {
      backgroundColor: c.primary,
      borderBottomRightRadius: 4,
    },
    aiBubble: {
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      borderBottomLeftRadius: 4,
    },
    msgTitle: {
      fontSize: fontSize.caption,
      fontWeight: fontWeight.bold,
      color: c.primary,
      marginBottom: 4,
    },
    msgText: {
      fontSize: fontSize.small,
      color: c.text,
      lineHeight: 20,
    },
    userMsgText: {
      color: c.white,
    },
    msgTime: {
      fontSize: 10,
      color: c.textSecondary,
      marginTop: 4,
      alignSelf: "flex-end",
    },
    actionsBox: {
      flexDirection: "row",
      flexWrap: "wrap",
      marginTop: spacing.xs,
      gap: 6,
    },
    msgActionBtn: {
      backgroundColor: c.primaryLight,
      paddingVertical: 6,
      paddingHorizontal: 10,
      borderRadius: radius.sm,
    },
    msgActionText: {
      fontSize: fontSize.caption,
      fontWeight: fontWeight.bold,
      color: c.primary,
    },
    inputBar: {
      flexDirection: "row",
      alignItems: "center",
      padding: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: c.border,
      backgroundColor: c.card,
      gap: spacing.xs,
    },
    textInput: {
      flex: 1,
      height: 42,
      backgroundColor: c.background,
      borderRadius: radius.round,
      paddingHorizontal: spacing.md,
      color: c.text,
      fontSize: fontSize.small,
      borderWidth: 1,
      borderColor: c.inputBorder,
    },
    sendBtn: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: c.primary,
      justifyContent: "center",
      alignItems: "center",
    },
  });
