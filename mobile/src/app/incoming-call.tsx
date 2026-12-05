import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, Vibration, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import { FontAwesome5 } from '@expo/vector-icons';
import { setAudioModeAsync, useAudioPlayer } from 'expo-audio';
import { formatCallDuration, getCallerInitials } from '../logic/fakeCall';

// Local bundled WAV ringtone so incoming-call audio works 100% offline.
const RINGTONE_SOURCE = require('../../assets/audio/ringtone.wav');

function readParam(value: string | string[] | undefined, fallback: string): string {
  if (Array.isArray(value)) return value[0] || fallback;
  return value || fallback;
}

export default function IncomingCallScreen() {
  const params = useLocalSearchParams<{
    callerName?: string | string[];
    callerSubtitle?: string | string[];
    callerInitials?: string | string[];
    avatarColor?: string | string[];
    audioScript?: string | string[];
  }>();

  const callerName = readParam(params.callerName, 'Mom');
  const callerSubtitle = readParam(params.callerSubtitle, 'Simulated Incoming Call');
  const callerInitials = readParam(params.callerInitials, getCallerInitials(callerName));
  const avatarColor = readParam(params.avatarColor, '#3A3A3C');
  const audioScript = readParam(
    params.audioScript,
    'Hey, I am waiting outside for you. Stay on the line until you reach safely.'
  );

  const router = useRouter();
  const navigation = useNavigation();

  const [isAnswered, setIsAnswered] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaker, setIsSpeaker] = useState(true);
  const [pulseScale] = useState(() => new Animated.Value(1));

  const player = useAudioPlayer(RINGTONE_SOURCE);
  const playerRef = useRef(player);
  const pulseAnimRef = useRef<Animated.CompositeAnimation | null>(null);
  const autoDeclineTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const endedRef = useRef(false);

  useEffect(() => {
    playerRef.current = player;
  }, [player]);

  const stopRingtoneAndVibration = useCallback(() => {
    if (Platform.OS !== 'web') {
      try {
        Vibration.cancel();
      } catch {}
    }
    if (autoDeclineTimerRef.current) {
      clearTimeout(autoDeclineTimerRef.current);
      autoDeclineTimerRef.current = null;
    }
    if (pulseAnimRef.current) {
      pulseAnimRef.current.stop();
      pulseAnimRef.current = null;
    }
    const p = playerRef.current;
    if (p) {
      try {
        p.loop = false;
        p.pause();
        void p.seekTo(0);
      } catch {}
    }
  }, []);

  const handleEndCall = useCallback(() => {
    if (endedRef.current) return;
    endedRef.current = true;
    stopRingtoneAndVibration();
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(tabs)');
    }
  }, [router, stopRingtoneAndVibration]);

  // Configure audio playback so ringtone plays reliably even if phone ringer mode is quiet.
  useEffect(() => {
    if (Platform.OS !== 'web') {
      void setAudioModeAsync({
        playsInSilentMode: true,
        shouldPlayInBackground: false,
      }).catch(() => {});
    }
  }, []);

  // Ensure ringtone and vibration stop immediately if user backs out via gesture or hardware back.
  useEffect(() => {
    const unsub = navigation.addListener('beforeRemove', () => {
      endedRef.current = true;
      stopRingtoneAndVibration();
    });
    return unsub;
  }, [navigation, stopRingtoneAndVibration]);

  // Start ringing & vibrating while unanswered; stop immediately on answer or unmount.
  useEffect(() => {
    if (isAnswered) {
      stopRingtoneAndVibration();
      return;
    }

    if (Platform.OS !== 'web') {
      try {
        Vibration.vibrate([1000, 1000], true);
      } catch {}
    }

    const p = playerRef.current;
    if (p) {
      try {
        p.loop = true;
        p.volume = 1.0;
        p.play();
      } catch {}
    }

    const loopAnim = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseScale, { toValue: 1.12, duration: 900, useNativeDriver: true }),
        Animated.timing(pulseScale, { toValue: 1, duration: 900, useNativeDriver: true }),
      ])
    );
    pulseAnimRef.current = loopAnim;
    loopAnim.start();

    autoDeclineTimerRef.current = setTimeout(() => {
      handleEndCall();
    }, 60_000);

    return () => {
      stopRingtoneAndVibration();
    };
  }, [isAnswered, pulseScale, stopRingtoneAndVibration, handleEndCall]);

  // Live call duration counter once accepted.
  useEffect(() => {
    if (!isAnswered) return;
    const timer = setInterval(() => {
      setCallDuration(prev => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [isAnswered]);

  const handleAnswer = () => {
    stopRingtoneAndVibration();
    setIsAnswered(true);
  };

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.topSection}>
        <Text style={styles.simBanner}>{callerSubtitle}</Text>

        <Animated.View
          style={[
            styles.avatarOuterRing,
            !isAnswered && { transform: [{ scale: pulseScale }] },
          ]}
        >
          <View style={[styles.avatarContainer, { backgroundColor: avatarColor }]}>
            <Text style={styles.avatarInitials}>{callerInitials}</Text>
          </View>
        </Animated.View>

        <Text style={styles.callerName} numberOfLines={2}>
          {callerName}
        </Text>
        <Text style={styles.statusText}>
          {isAnswered ? `Connected · ${formatCallDuration(callDuration)}` : 'Incoming Call…'}
        </Text>
      </View>

      {isAnswered ? (
        <View style={styles.middleSection}>
          <View style={styles.scriptCard}>
            <Text style={styles.scriptTitle}>Conversation Prompt</Text>
            <Text style={styles.scriptText}>&ldquo;{audioScript}&rdquo;</Text>
          </View>

          <View style={styles.inCallToolsRow}>
            <Pressable
              onPress={() => setIsMuted(m => !m)}
              style={[styles.toolButton, isMuted && styles.toolButtonActive]}
              accessibilityRole="button"
              accessibilityLabel={isMuted ? 'Unmute microphone' : 'Mute microphone'}
            >
              <FontAwesome5 name={isMuted ? 'microphone-slash' : 'microphone'} size={20} color="#FFFFFF" />
              <Text style={styles.toolLabel}>{isMuted ? 'Muted' : 'Mute'}</Text>
            </Pressable>

            <Pressable
              onPress={() => setIsSpeaker(s => !s)}
              style={[styles.toolButton, isSpeaker && styles.toolButtonActive]}
              accessibilityRole="button"
              accessibilityLabel={isSpeaker ? 'Turn speaker off' : 'Turn speaker on'}
            >
              <FontAwesome5 name="volume-up" size={20} color="#FFFFFF" />
              <Text style={styles.toolLabel}>{isSpeaker ? 'Speaker On' : 'Earpiece'}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      <View style={styles.bottomSection}>
        {!isAnswered ? (
          <View style={styles.actionsContainer}>
            <View style={styles.actionButtonWrapper}>
              <Pressable
                style={({ pressed }) => [styles.callButton, styles.declineButton, pressed && { opacity: 0.85 }]}
                onPress={handleEndCall}
                accessibilityRole="button"
                accessibilityLabel="Decline incoming fake call"
              >
                <FontAwesome5 name="phone-slash" size={26} color="#FFFFFF" />
              </Pressable>
              <Text style={styles.actionText}>Decline</Text>
            </View>

            <View style={styles.actionButtonWrapper}>
              <Pressable
                style={({ pressed }) => [styles.callButton, styles.answerButton, pressed && { opacity: 0.85 }]}
                onPress={handleAnswer}
                accessibilityRole="button"
                accessibilityLabel="Accept incoming fake call"
              >
                <FontAwesome5 name="phone" size={26} color="#FFFFFF" />
              </Pressable>
              <Text style={styles.actionText}>Accept</Text>
            </View>
          </View>
        ) : (
          <View style={styles.actionsContainerSingle}>
            <View style={styles.actionButtonWrapper}>
              <Pressable
                style={({ pressed }) => [styles.callButton, styles.declineButton, pressed && { opacity: 0.85 }]}
                onPress={handleEndCall}
                accessibilityRole="button"
                accessibilityLabel="End fake call"
              >
                <FontAwesome5 name="phone-slash" size={26} color="#FFFFFF" />
              </Pressable>
              <Text style={styles.actionText}>End Call</Text>
            </View>
          </View>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#111318',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
  },
  topSection: {
    alignItems: 'center',
    marginTop: 48,
  },
  simBanner: {
    fontSize: 13,
    fontWeight: '600',
    color: '#9CA3AF',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    marginBottom: 24,
  },
  avatarOuterRing: {
    width: 132,
    height: 132,
    borderRadius: 66,
    backgroundColor: 'rgba(255,255,255,0.08)',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 22,
  },
  avatarContainer: {
    width: 112,
    height: 112,
    borderRadius: 56,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarInitials: {
    fontSize: 38,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  callerName: {
    fontSize: 32,
    fontWeight: '500',
    color: '#FFFFFF',
    textAlign: 'center',
    marginBottom: 8,
  },
  statusText: {
    fontSize: 17,
    color: '#A1A1AA',
    fontVariant: ['tabular-nums'],
  },
  middleSection: {
    gap: 24,
  },
  scriptCard: {
    backgroundColor: 'rgba(255,255,255,0.07)',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)',
  },
  scriptTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: '#76D2DB',
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginBottom: 6,
  },
  scriptText: {
    fontSize: 15,
    color: '#E5E7EB',
    lineHeight: 22,
  },
  inCallToolsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 28,
  },
  toolButton: {
    width: 90,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.08)',
    alignItems: 'center',
    gap: 6,
  },
  toolButtonActive: {
    backgroundColor: 'rgba(118, 210, 219, 0.25)',
    borderWidth: 1,
    borderColor: '#76D2DB',
  },
  toolLabel: {
    fontSize: 12,
    color: '#FFFFFF',
    fontWeight: '600',
  },
  bottomSection: {
    marginBottom: 44,
  },
  actionsContainer: {
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    width: '100%',
  },
  actionsContainerSingle: {
    flexDirection: 'row',
    justifyContent: 'center',
    width: '100%',
  },
  actionButtonWrapper: {
    alignItems: 'center',
  },
  callButton: {
    width: 76,
    height: 76,
    borderRadius: 38,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 10,
  },
  declineButton: {
    backgroundColor: '#FF3B30',
  },
  answerButton: {
    backgroundColor: '#34C759',
  },
  actionText: {
    fontSize: 15,
    fontWeight: '600',
    color: '#FFFFFF',
  },
});
