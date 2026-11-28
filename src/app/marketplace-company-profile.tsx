import { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View } from 'react-native';
import { ArrowLeft, Check } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { gwaliorLocalities, marketplaceAccent, marketplaceBackground, marketplaceBorder } from '@/components/marketplace-ui';
import { useAppColorScheme } from '@/hooks/app-theme';
import { fetchMyMarketplaceCompanyProfile, saveMarketplaceCompanyProfile } from '@/lib/marketplace';
import { FeedBottomNav } from '@/components/feed-bottom-nav';

export default function MarketplaceCompanyProfileScreen() {
  const router = useRouter();
  const dark = useAppColorScheme() === 'dark';
  const [name, setName] = useState('');
  const [about, setAbout] = useState('');
  const [locality, setLocality] = useState('Gwalior');
  const [contactPhone, setContactPhone] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    let active = true;
    void fetchMyMarketplaceCompanyProfile().then((profile) => {
      if (!active || !profile) return;
      setName(profile.name);
      setAbout(profile.about);
      setLocality(profile.locality);
      setContactPhone(profile.contactPhone);
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load your company profile.');
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function save() {
    if (saving) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      await saveMarketplaceCompanyProfile({ name, about, locality, contactPhone });
      setSuccess('Company profile saved. It will appear on your job listings.');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Could not save your company profile.');
    } finally {
      setSaving(false);
    }
  }

  const foreground = dark ? '#F5F5F5' : '#17243A';
  const muted = dark ? '#A3A3A3' : '#77849A';
  const surface = dark ? '#1B1B1B' : '#FFFFFF';
  const border = dark ? marketplaceBorder : '#E5EAF2';

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safeArea, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <View style={styles.header}>
        <Pressable accessibilityLabel="Back to dashboard" onPress={() => router.back()} style={styles.backButton}>
          <ArrowLeft color={foreground} size={20} />
        </Pressable>
        <View style={styles.headerCopy}>
          <Text style={[styles.title, { color: foreground }]}>Company profile</Text>
          <Text style={[styles.subtitle, { color: muted }]}>One business profile for all your job posts</Text>
        </View>
      </View>

      {loading ? (
        <View style={styles.loading}><ActivityIndicator color={marketplaceAccent} /></View>
      ) : (
        <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 112 }]} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          <View style={[styles.introCard, { backgroundColor: surface, borderColor: border }]}>
            <Text style={[styles.introTitle, { color: foreground }]}>Build trust with applicants</Text>
            <Text style={[styles.introCopy, { color: muted }]}>
              Add your business details once. They are shared across your job vacancies, and you can manage multiple openings from your Marketplace dashboard.
            </Text>
          </View>

          <Field label="Company name *" value={name} onChangeText={setName} placeholder="e.g. ABC Enterprises" dark={dark} />
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: foreground }]}>About your business</Text>
            <TextInput
              multiline
              maxLength={2000}
              onChangeText={setAbout}
              placeholder="What does your business do?"
              placeholderTextColor={muted}
              style={[styles.input, styles.aboutInput, { backgroundColor: surface, borderColor: border, color: foreground }]}
              textAlignVertical="top"
              value={about}
            />
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: foreground }]}>Business locality *</Text>
            <View style={styles.chips}>
              {gwaliorLocalities.map((place) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: locality === place }}
                  key={place}
                  onPress={() => setLocality(place)}
                  style={[styles.chip, { backgroundColor: locality === place ? marketplaceAccent : surface, borderColor: locality === place ? marketplaceAccent : border }]}>
                  <Text style={[styles.chipText, { color: locality === place ? '#17120B' : foreground }]}>{place}</Text>
                </Pressable>
              ))}
            </View>
            <Field label="Other locality" value={locality} onChangeText={setLocality} placeholder="Enter your Gwalior locality" dark={dark} />
          </View>

          <Field label="Business contact phone" value={contactPhone} onChangeText={setContactPhone} placeholder="Optional" keyboardType="phone-pad" dark={dark} />

          {error ? <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text> : null}
          {success ? <Text accessibilityLiveRegion="polite" style={styles.success}>{success}</Text> : null}
          <Pressable accessibilityRole="button" disabled={saving} onPress={() => void save()} style={[styles.saveButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color="#17120B" /> : <Check color="#17120B" size={18} />}
            <Text style={styles.saveText}>{saving ? 'Saving…' : 'Save company profile'}</Text>
          </Pressable>
        </ScrollView>
      )}
      <FeedBottomNav activeTab="Market" onNotice={() => undefined} />
    </SafeAreaView>
  );
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  dark,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'phone-pad';
  dark: boolean;
}) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={[styles.label, { color: dark ? '#F5F5F5' : '#17243A' }]}>{label}</Text>
      <TextInput
        keyboardType={keyboardType}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={dark ? '#858585' : '#8993A2'}
        style={[styles.input, { backgroundColor: dark ? '#1B1B1B' : '#FFFFFF', borderColor: dark ? marketplaceBorder : '#E5EAF2', color: dark ? '#F5F5F5' : '#17243A' }]}
        value={value}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  header: { minHeight: 65, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 15 },
  backButton: { width: 38, height: 38, alignItems: 'center', justifyContent: 'center', borderRadius: 19 },
  headerCopy: { flex: 1, gap: 3 },
  title: { fontSize: 17, fontWeight: '800' },
  subtitle: { fontSize: 10 },
  loading: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  content: { gap: 15, paddingHorizontal: 18, paddingBottom: 30 },
  introCard: { gap: 7, padding: 14, borderWidth: 1, borderRadius: 16 },
  introTitle: { fontSize: 13, fontWeight: '800' },
  introCopy: { fontSize: 11, lineHeight: 17 },
  fieldGroup: { gap: 8 },
  label: { fontSize: 11, fontWeight: '700' },
  input: { minHeight: 46, paddingHorizontal: 12, paddingVertical: 11, borderWidth: 1, borderRadius: 12, fontSize: 12 },
  aboutInput: { minHeight: 120 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 7 },
  chip: { minHeight: 31, justifyContent: 'center', paddingHorizontal: 10, borderWidth: 1, borderRadius: 16 },
  chipText: { fontSize: 9, fontWeight: '700' },
  error: { color: '#E45E69', fontSize: 11 },
  success: { color: '#3BB77A', fontSize: 11 },
  saveButton: { minHeight: 47, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 14, backgroundColor: marketplaceAccent },
  saveText: { color: '#17120B', fontSize: 12, fontWeight: '800' },
  disabled: { opacity: 0.6 },
});
