import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { createThemeAwareStyles, useAppColorScheme } from '@/hooks/app-theme';
import { unregisterCurrentDevicePushToken } from '@/hooks/notification-provider';
import { supabase } from '@/lib/supabase';

type ScreenMode = 'sign-in' | 'create-account' | 'forgot-password' | 'verify-otp';

const colors = {
  background: '#FFFFFF',
  surface: '#FFFFFF',
  ink: '#17243A',
  muted: '#727F92',
  forest: '#246BDE',
  forestLight: '#5795F2',
  orange: '#74A9F5',
  border: '#E1E9F4',
  error: '#C34855',
};

export default function HomeScreen() {
  useAppColorScheme();
  const router = useRouter();
  const [mode, setMode] = useState<ScreenMode>('sign-in');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [otp, setOtp] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [notice, setNotice] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    let isMounted = true;

    supabase.auth.getSession().then(({ data, error }) => {
      if (!isMounted) return;
      if (error) {
        setNotice(error.message);
        return;
      }
      if (data.session) router.replace('/feed');
    }).catch((error: unknown) => {
      if (isMounted) {
        setNotice(error instanceof Error ? error.message : 'Unable to restore your session.');
      }
    });

    return () => {
      isMounted = false;
    };
  }, [router]);

  const isSignIn = mode === 'sign-in';
  const isCreateAccount = mode === 'create-account';
  const isVerifyOtp = mode === 'verify-otp';
  const title = isSignIn
    ? 'Welcome back'
    : isCreateAccount
      ? 'Join the community'
      : isVerifyOtp
        ? 'Verify your email'
        : 'Reset password';
  const description = isSignIn
    ? 'Your people and your city are right here.'
    : isCreateAccount
      ? 'Make new connections, right here at home.'
      : isVerifyOtp
        ? `Enter the 6-digit code sent to ${identifier}.`
        : 'Enter your email and we’ll help you get back in.';

  function changeMode(nextMode: ScreenMode) {
    setMode(nextMode);
    setNotice('');
  }

  async function handleSubmit() {
    if (isSubmitting) return;
    setNotice('');
    if (isCreateAccount && !name.trim()) {
      setNotice('Please enter your name.');
      return;
    }
    if (isCreateAccount && !/^[a-zA-Z0-9_]{3,24}$/.test(username.trim())) {
      setNotice('Username must be 3–24 characters and use only letters, numbers, or underscores.');
      return;
    }
    if (!identifier.trim()) {
      setNotice('Enter your email to continue.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier.trim())) {
      setNotice('Enter a valid email address.');
      return;
    }
    if (isVerifyOtp && !/^\d{6}$/.test(otp.trim())) {
      setNotice('Enter the 6-digit code from your email.');
      return;
    }
    if ((isSignIn || isCreateAccount) && !password) {
      setNotice(isCreateAccount ? 'Create a password to continue.' : 'Enter your password to continue.');
      return;
    }
    if (isCreateAccount && password.length < 8) {
      setNotice('Your password must be at least 8 characters.');
      return;
    }

    setIsSubmitting(true);
    try {
      const email = identifier.trim().toLowerCase();
      if (isVerifyOtp) {
        const { error } = await supabase.auth.verifyOtp({
          email,
          token: otp.trim(),
          type: 'signup',
        });
        if (error) throw error;
        router.replace('/feed');
      } else if (isSignIn) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        router.replace('/feed');
      } else if (isCreateAccount) {
        const normalizedUsername = username.trim().toLowerCase();
        const { data: isUsernameAvailable, error: availabilityError } = await supabase.rpc(
          'is_username_available',
          { candidate_username: normalizedUsername },
        );
        if (availabilityError) throw availabilityError;
        if (!isUsernameAvailable) {
          setNotice('That username is already taken. Please choose another one.');
          return;
        }

        const { data, error } = await supabase.auth.signUp({
          email,
          password,
          options: { data: { full_name: name.trim(), username: normalizedUsername } },
        });
        if (error) throw error;
        if (data.session) {
          try {
            await unregisterCurrentDevicePushToken();
          } catch (unregisterError) {
            console.warn('Could not unregister this device from push notifications after signup.', unregisterError);
          }
          await supabase.auth.signOut();
          throw new Error('Email OTP confirmation is disabled. Enable Confirm Email in Supabase Auth before allowing signups.');
        }
        setMode('verify-otp');
        setNotice('A 6-digit verification code has been sent to your email.');
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email);
        if (error) throw error;
        setNotice('If an account exists for that email, password reset instructions are on the way.');
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Something went wrong. Please try again.';
      if (isVerifyOtp && message.toLowerCase().includes('username is already taken')) {
        setMode('create-account');
        setNotice('That username was claimed before verification. Choose another username and create your account again.');
      } else {
        setNotice(message);
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleResendOtp() {
    if (isSubmitting) return;
    setNotice('');
    setIsSubmitting(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: identifier.trim().toLowerCase(),
      });
      if (error) throw error;
      setNotice('A new verification code has been sent to your email.');
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Unable to resend the code. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={styles.card}>
            <View style={styles.hero}>
              <View style={styles.brandRow}>
                <View style={styles.brandMark}>
                  <View style={styles.brandMarkDot} />
                  <View style={styles.brandMarkLine} />
                  <View style={styles.brandMarkDotSmall} />
                </View>
                <Text style={styles.brandName}>
                  gwalior<Text style={styles.brandNameAccent}>wale</Text>
                </Text>
              </View>
            </View>

            <View style={styles.form}>
              {mode !== 'sign-in' && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => changeMode(isVerifyOtp ? 'create-account' : 'sign-in')}
                  style={styles.backLink}>
                  <Text style={styles.backArrow}>‹</Text>
                  <Text style={styles.backText}>
                    {isVerifyOtp ? 'Back to sign up' : 'Back to sign in'}
                  </Text>
                </Pressable>
              )}

              <Text style={styles.title}>
                {isSignIn ? 'Welcome Back to\nGwaliorwale!' : title}
              </Text>
              {!isSignIn && (
                <Text style={styles.description}>{description}</Text>
              )}

              {isCreateAccount && (
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Your name</Text>
                  <TextInput
                    accessibilityLabel="Your name"
                    autoCapitalize="words"
                    autoComplete="name"
                    onChangeText={setName}
                    placeholder="How should we call you?"
                    placeholderTextColor="#A29DB2"
                    returnKeyType="next"
                    style={styles.input}
                    value={name}
                  />
                </View>
              )}

              {isCreateAccount && (
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Username</Text>
                  <TextInput
                    accessibilityLabel="Username"
                    autoCapitalize="none"
                    autoComplete="username"
                    onChangeText={setUsername}
                    placeholder="Choose a username"
                    placeholderTextColor="#A29DB2"
                    returnKeyType="next"
                    style={styles.input}
                    value={username}
                  />
                </View>
              )}

              {!isVerifyOtp && (
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Email address</Text>
                  <TextInput
                    accessibilityLabel="Email address"
                    autoCapitalize="none"
                    autoComplete="email"
                    keyboardType="email-address"
                    onChangeText={setIdentifier}
                    placeholder="you@example.com"
                    placeholderTextColor="#A29DB2"
                    returnKeyType={isSignIn ? 'next' : 'done'}
                    style={styles.input}
                    value={identifier}
                  />
                </View>
              )}

              {isVerifyOtp && (
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Email verification code</Text>
                  <TextInput
                    accessibilityLabel="Email verification code"
                    autoComplete="one-time-code"
                    keyboardType="number-pad"
                    maxLength={6}
                    onChangeText={setOtp}
                    placeholder="6-digit code"
                    placeholderTextColor="#A29DB2"
                    returnKeyType="done"
                    style={styles.input}
                    value={otp}
                  />
                </View>
              )}

              {(isSignIn || isCreateAccount) && (
                <View style={styles.fieldGroup}>
                  <View style={styles.labelRow}>
                    <Text style={[styles.label, styles.labelInRow]}>Password</Text>
                  </View>
                  <View style={styles.passwordBox}>
                    <TextInput
                      accessibilityLabel="Password"
                      autoCapitalize="none"
                      autoComplete={isSignIn ? 'current-password' : 'new-password'}
                      onChangeText={setPassword}
                      onSubmitEditing={handleSubmit}
                      placeholder={isCreateAccount ? 'At least 8 characters' : 'Enter your password'}
                      placeholderTextColor="#A29DB2"
                      returnKeyType="done"
                      secureTextEntry={!passwordVisible}
                      style={styles.passwordInput}
                      value={password}
                    />
                    <Pressable
                      accessibilityLabel={passwordVisible ? 'Hide password' : 'Show password'}
                      accessibilityRole="button"
                      hitSlop={8}
                      onPress={() => setPasswordVisible(!passwordVisible)}>
                      <Text style={styles.showPassword}>{passwordVisible ? 'Hide' : 'Show'}</Text>
                    </Pressable>
                  </View>
                </View>
              )}

              {notice ? (
                <Text accessibilityLiveRegion="polite" style={styles.notice}>
                  {notice}
                </Text>
              ) : null}

              <Pressable
                accessibilityRole="button"
                disabled={isSubmitting}
                onPress={handleSubmit}
                style={({ pressed }) => [
                  styles.primaryButton,
                  (pressed || isSubmitting) && styles.pressed,
                ]}>
                <Text style={styles.primaryButtonText}>
                  {isSubmitting
                    ? 'Please wait...'
                    : isSignIn
                      ? 'Sign in'
                      : isCreateAccount
                        ? 'Create account'
                        : isVerifyOtp
                          ? 'Verify email'
                          : 'Send reset link'}
                </Text>
                <Text style={styles.buttonArrow}>→</Text>
              </Pressable>

              {isVerifyOtp && (
                <Pressable
                  accessibilityRole="button"
                  disabled={isSubmitting}
                  onPress={handleResendOtp}
                  style={styles.forgotLink}>
                  <Text style={styles.inlineLink}>Resend verification code</Text>
                </Pressable>
              )}

              {isSignIn && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => changeMode('forgot-password')}
                  style={styles.forgotLink}>
                  <Text style={styles.inlineLink}>Forgot password?</Text>
                </Pressable>
              )}

              {isSignIn && (
                <>
                  <View style={styles.divider}>
                    <View style={styles.dividerLine} />
                    <Text style={styles.dividerText}>or continue with</Text>
                    <View style={styles.dividerLine} />
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setNotice('Google sign-in is not connected yet. Please check back soon.')}
                    style={({ pressed }) => [styles.googleButton, pressed && styles.pressed]}>
                    <View style={styles.googleIcon}>
                      <Text style={styles.googleG}>G</Text>
                    </View>
                    <Text style={styles.googleButtonText}>Continue with Google</Text>
                  </Pressable>
                  <View style={styles.signupPrompt}>
                    <Text style={styles.signupText}>New around here? </Text>
                    <Pressable accessibilityRole="button" onPress={() => changeMode('create-account')}>
                      <Text style={styles.inlineLink}>Create an account</Text>
                    </Pressable>
                  </View>
                </>
              )}

              {isCreateAccount && (
                <View style={styles.signupPrompt}>
                  <Text style={styles.signupText}>Already a member? </Text>
                  <Pressable accessibilityRole="button" onPress={() => changeMode('sign-in')}>
                    <Text style={styles.inlineLink}>Sign in</Text>
                  </Pressable>
                </View>
              )}

              {mode === 'forgot-password' && (
                <Text style={styles.recoveryHint}>
                  We’ll send password reset instructions to the email address linked to your account.
                </Text>
              )}

              <Text style={styles.footer}>A better social life starts close to home.</Text>
            </View>
          </View>
          <Text style={styles.bottomNote}>ROOTED IN GWALIOR · OPEN TO EVERYONE</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = createThemeAwareStyles(StyleSheet.create({
  flex: {
    flex: 1,
  },
  safeArea: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    overflow: 'hidden',
    borderRadius: 0,
    backgroundColor: colors.surface,
  },
  hero: {
    height: 114,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  brandRow: {
    flexDirection: 'column',
    alignItems: 'center',
    gap: 7,
  },
  brandMark: {
    width: 39,
    height: 34,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.forest,
  },
  brandMarkDot: {
    position: 'absolute',
    width: 6,
    height: 6,
    top: 7,
    left: 8,
    borderRadius: 3,
    backgroundColor: '#FFFFFF',
  },
  brandMarkLine: {
    width: 18,
    height: 2,
    marginTop: 6,
    borderRadius: 2,
    backgroundColor: '#FFFFFF',
    transform: [{ rotate: '-39deg' }],
  },
  brandMarkDotSmall: {
    position: 'absolute',
    width: 5,
    height: 5,
    right: 8,
    bottom: 7,
    borderRadius: 3,
    backgroundColor: colors.orange,
  },
  brandName: {
    color: colors.ink,
    fontSize: 19,
    fontWeight: '700',
    letterSpacing: -0.6,
  },
  brandNameAccent: {
    color: colors.forest,
  },
  form: {
    paddingHorizontal: 28,
    paddingTop: 12,
    paddingBottom: 20,
  },
  backLink: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    marginBottom: 17,
  },
  backArrow: {
    marginRight: 5,
    color: colors.forest,
    fontSize: 24,
    lineHeight: 24,
  },
  backText: {
    color: colors.forest,
    fontSize: 12,
    fontWeight: '600',
  },
  title: {
    color: colors.ink,
    fontSize: 24,
    lineHeight: 30,
    fontWeight: '700',
    letterSpacing: -0.4,
    textAlign: 'center',
  },
  description: {
    marginTop: 8,
    marginBottom: 23,
    color: colors.muted,
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
  fieldGroup: {
    marginBottom: 13,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  label: {
    marginBottom: 8,
    color: colors.ink,
    fontSize: 12,
    fontWeight: '600',
  },
  labelInRow: {
    marginBottom: 0,
  },
  input: {
    height: 50,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 25,
    paddingHorizontal: 17,
    color: colors.ink,
    backgroundColor: '#F5F8FC',
    fontSize: 13,
  },
  passwordBox: {
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 25,
    paddingHorizontal: 17,
    backgroundColor: '#F5F8FC',
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    padding: 0,
    color: colors.ink,
    fontSize: 13,
  },
  showPassword: {
    paddingLeft: 10,
    color: colors.forest,
    fontSize: 11,
    fontWeight: '700',
  },
  inlineLink: {
    color: colors.forest,
    fontSize: 11,
    fontWeight: '700',
  },
  forgotLink: {
    alignSelf: 'center',
    marginTop: 13,
  },
  notice: {
    marginTop: -4,
    marginBottom: 12,
    color: colors.error,
    fontSize: 12,
    lineHeight: 17,
  },
  primaryButton: {
    minHeight: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 25,
    backgroundColor: colors.forest,
  },
  primaryButtonText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  buttonArrow: {
    position: 'absolute',
    right: 17,
    color: '#FFFFFF',
    fontSize: 18,
  },
  pressed: {
    opacity: 0.8,
  },
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 19,
    marginBottom: 15,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: colors.border,
  },
  dividerText: {
    color: '#9691AA',
    fontSize: 10,
  },
  googleButton: {
    minHeight: 47,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 13,
    backgroundColor: colors.surface,
  },
  googleIcon: {
    width: 19,
    height: 19,
    marginRight: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  googleG: {
    color: '#4285F4',
    fontSize: 16,
    fontWeight: '700',
  },
  googleButtonText: {
    color: colors.ink,
    fontSize: 12,
    fontWeight: '600',
  },
  signupPrompt: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 18,
  },
  signupText: {
    color: colors.muted,
    fontSize: 11,
  },
  recoveryHint: {
    marginTop: 15,
    color: colors.muted,
    fontSize: 11,
    lineHeight: 17,
    textAlign: 'center',
  },
  footer: {
    marginTop: 23,
    color: '#9994AA',
    fontSize: 10,
    textAlign: 'center',
  },
  bottomNote: {
    marginTop: 17,
    color: '#8E88A5',
    fontSize: 9,
    fontWeight: '600',
    letterSpacing: 1.5,
    textAlign: 'center',
  },
}));
