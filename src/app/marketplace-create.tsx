import { useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { ArrowLeft, BriefcaseBusiness, Camera, Check, ChevronDown, MapPin, Plus, ShoppingBag, Trash2, Wrench, X } from 'lucide-react-native';
import * as DocumentPicker from 'expo-document-picker';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  gwaliorLocalities,
  jobCategories,
  marketplaceAccent,
  marketplaceBackground,
  marketplaceBorder,
  marketplaceSurface,
  productCategories,
  serviceCategories,
} from '@/components/marketplace-ui';
import {
  createMarketplaceListing,
  fetchMyMarketplaceCompanyProfile,
  fetchMarketplaceListing,
  updateMarketplaceListing,
  type MarketplaceJobType,
  type MarketplaceKind,
  type MarketplaceListingInput,
  type MarketplacePhotoInput,
} from '@/lib/marketplace';
import { useAppColorScheme } from '@/hooks/app-theme';
import { FeedBottomNav } from '@/components/feed-bottom-nav';

const jobTypes: { value: MarketplaceJobType; label: string }[] = [
  { value: 'full_time', label: 'Full-time' },
  { value: 'part_time', label: 'Part-time' },
  { value: 'work_from_home', label: 'Work from home' },
  { value: 'internship', label: 'Internship' },
  { value: 'freelance', label: 'Freelance' },
  { value: 'walk_in', label: 'Walk-in' },
  { value: 'government', label: 'Government' },
];

const kindInfo: Record<MarketplaceKind, { title: string; subtitle: string; icon: typeof ShoppingBag; color: string }> = {
  product: { title: 'Sell an item', subtitle: 'List new or used products in Gwalior', icon: ShoppingBag, color: '#3478F6' },
  job: { title: 'Post a job', subtitle: 'Hire people in Gwalior', icon: BriefcaseBusiness, color: '#25975F' },
  service: { title: 'Offer a service', subtitle: 'Promote your local services', icon: Wrench, color: '#DF842B' },
};

export default function MarketplaceCreateScreen() {
  const router = useRouter();
  const dark = useAppColorScheme() === 'dark';
  const params = useLocalSearchParams<{ kind?: string; id?: string }>();
  const initialKind = isMarketplaceKind(params.kind) ? params.kind : null;
  const [kind, setKind] = useState<MarketplaceKind | null>(initialKind);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [condition, setCondition] = useState<'new' | 'like_new' | 'used'>('used');
  const [price, setPrice] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [companyAbout, setCompanyAbout] = useState('');
  const [companyPhone, setCompanyPhone] = useState('');
  const [jobType, setJobType] = useState<MarketplaceJobType>('full_time');
  const [salaryMin, setSalaryMin] = useState('');
  const [salaryMax, setSalaryMax] = useState('');
  const [experience, setExperience] = useState('');
  const [description, setDescription] = useState('');
  const [locality, setLocality] = useState('');
  const [otherLocality, setOtherLocality] = useState(false);
  const [contactPhone, setContactPhone] = useState('');
  const [photos, setPhotos] = useState<MarketplacePhotoInput[]>([]);
  const [loadingListing, setLoadingListing] = useState(Boolean(params.id));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (params.id) return;
    let active = true;
    void fetchMyMarketplaceCompanyProfile().then((profile) => {
      if (!active || !profile) return;
      setCompanyName(profile.name);
      setCompanyAbout(profile.about);
      setCompanyPhone(profile.contactPhone);
    }).catch((profileError: unknown) => {
      if (active) setError(profileError instanceof Error ? profileError.message : 'Could not load your company profile.');
    });
    return () => {
      active = false;
    };
  }, [params.id]);

  const kindOptions = useMemo(() => kind === 'product'
    ? productCategories
    : kind === 'job' ? jobCategories : kind === 'service' ? serviceCategories : [], [kind]);

  useEffect(() => {
    if (!params.id) return;
    let active = true;
    void fetchMarketplaceListing(params.id).then((listing) => {
      if (!active) return;
      if (!listing) {
        setError('This listing could not be found.');
        return;
      }
      setKind(listing.kind);
      setTitle(listing.title);
      setCategory(listing.category);
      setCondition(listing.condition ?? 'used');
      setPrice(listing.price === null ? '' : String(listing.price));
      setCompanyName(listing.companyName ?? '');
      setCompanyAbout(listing.companyAbout);
      if (listing.kind === 'job') setCompanyPhone(listing.contactPhone);
      setJobType(listing.jobType ?? 'full_time');
      setSalaryMin(listing.salaryMin === null ? '' : String(listing.salaryMin));
      setSalaryMax(listing.salaryMax === null ? '' : String(listing.salaryMax));
      setExperience(listing.experience);
      setDescription(listing.description);
      setLocality(listing.locality);
      setOtherLocality(!gwaliorLocalities.includes(listing.locality));
      setContactPhone(listing.contactPhone);
      setPhotos(listing.photos.map((photo) => ({
        uri: photo.url,
        name: photo.name,
        mimeType: photo.mimeType,
      })));
    }).catch((loadError: unknown) => {
      if (active) setError(loadError instanceof Error ? loadError.message : 'Could not load listing.');
    }).finally(() => {
      if (active) setLoadingListing(false);
    });
    return () => {
      active = false;
    };
  }, [params.id]);

  async function choosePhotos() {
    setError('');
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['image/*'],
        multiple: true,
        copyToCacheDirectory: true,
      });
      if (result.canceled) return;
      const additions = result.assets.map((asset) => ({
        uri: asset.uri,
        name: asset.name,
        mimeType: asset.mimeType || 'image/jpeg',
        size: asset.size,
      }));
      setPhotos((current) => [...current, ...additions].slice(0, 6));
      if (additions.length + photos.length > 6) setError('You can upload up to 6 photos.');
    } catch (pickerError) {
      setError(pickerError instanceof Error ? pickerError.message : 'Could not open your photos.');
    }
  }

  async function publish() {
    if (!kind || saving) return;
    setSaving(true);
    setError('');
    setSuccess('');
    const asAmount = (value: string) => value.trim() ? Number(value.replace(/,/g, '')) : null;
    const input: MarketplaceListingInput = {
      kind,
      title,
      category,
      condition: kind === 'product' ? condition : null,
      price: kind === 'job' ? null : asAmount(price),
      companyName: kind === 'job' ? companyName : undefined,
      companyAbout: kind === 'job' ? companyAbout : undefined,
      jobType: kind === 'job' ? jobType : null,
      salaryMin: kind === 'job' ? asAmount(salaryMin) : null,
      salaryMax: kind === 'job' ? asAmount(salaryMax) : null,
      experience: kind === 'job' ? experience : '',
      description,
      locality,
      contactPhone: kind === 'job' ? companyPhone : contactPhone,
      photos,
    };

    try {
      if (params.id) await updateMarketplaceListing(params.id, input);
      else await createMarketplaceListing(input);
      setSuccess(params.id ? 'Your listing has been updated.' : 'Your listing is live in Marketplace.');
      setTimeout(() => router.replace('/marketplace-dashboard'), 650);
    } catch (publishError) {
      setError(publishError instanceof Error ? publishError.message : 'Could not publish listing.');
    } finally {
      setSaving(false);
    }
  }

  const foreground = dark ? '#F5F5F5' : '#17243A';
  const muted = dark ? '#A3A3A3' : '#77849A';
  const fieldSurface = dark ? '#1B1B1B' : '#FFFFFF';
  const border = dark ? marketplaceBorder : '#E5EAF2';

  if (!kind) {
    return (
      <SafeAreaView edges={['top', 'bottom']} style={[styles.safeArea, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
        <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
        <View style={styles.topBar}>
          <Pressable accessibilityLabel="Back" onPress={() => router.back()} style={styles.backButton}>
            <ArrowLeft color={foreground} size={20} />
          </Pressable>
          <Text style={[styles.pageTitle, { color: foreground }]}>Create something</Text>
          <View style={styles.backButton} />
        </View>
        <Text style={[styles.pageSubtitle, { color: muted }]}>Choose what you want to publish</Text>
        <View style={styles.kindOptions}>
          {(Object.keys(kindInfo) as MarketplaceKind[]).map((value) => {
            const option = kindInfo[value];
            const Icon = option.icon;
            return (
              <Pressable
                accessibilityRole="button"
                key={value}
                onPress={() => setKind(value)}
                style={[styles.kindCard, { backgroundColor: fieldSurface, borderColor: border }]}>
                <View style={[styles.kindIcon, { backgroundColor: option.color }]}><Icon color="#FFFFFF" size={21} /></View>
                <View style={styles.kindCopy}>
                  <Text style={[styles.kindTitle, { color: foreground }]}>{option.title}</Text>
                  <Text style={[styles.kindSubtitle, { color: muted }]}>{option.subtitle}</Text>
                </View>
                <Text style={styles.kindArrow}>›</Text>
              </Pressable>
            );
          })}
        </View>
        <FeedBottomNav
          activeTab="Market"
          onNotice={() => undefined}
        />
      </SafeAreaView>
    );
  }

  if (loadingListing) {
    return (
      <SafeAreaView style={[styles.safeArea, styles.loading, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
        <ActivityIndicator color={marketplaceAccent} />
        <FeedBottomNav activeTab="Market" onNotice={() => undefined} />
      </SafeAreaView>
    );
  }

  const info = kindInfo[kind];
  const titleLabel = kind === 'product' ? 'Item title' : kind === 'job' ? 'Job title' : 'Service name';
  const placeOptions = [...gwaliorLocalities, 'Other locality'];

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safeArea, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.flex}>
        <View style={styles.topBar}>
          <Pressable accessibilityLabel="Back" onPress={() => router.back()} style={styles.backButton}>
            <ArrowLeft color={foreground} size={20} />
          </Pressable>
          <Text style={[styles.pageTitle, { color: foreground }]}>{params.id ? 'Edit listing' : info.title}</Text>
          <View style={styles.backButton} />
        </View>
        <ScrollView
          contentContainerStyle={[styles.form, { paddingBottom: 176 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}>
          <View style={[styles.photoPicker, { borderColor: border, backgroundColor: fieldSurface }]}>
            {photos.length ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photoStrip}>
                {photos.map((photo, index) => (
                  <View key={`${photo.uri}-${index}`} style={styles.photoThumb}>
                    <ExpoImage source={{ uri: photo.uri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                    <Pressable
                      accessibilityLabel="Remove photo"
                      onPress={() => setPhotos((current) => current.filter((_, photoIndex) => photoIndex !== index))}
                      style={styles.removePhoto}>
                      <Trash2 color="#FFFFFF" size={13} />
                    </Pressable>
                  </View>
                ))}
                {photos.length < 6 ? (
                  <Pressable accessibilityRole="button" onPress={() => void choosePhotos()} style={styles.addPhotoSmall}>
                    <Plus color={marketplaceAccent} size={20} />
                  </Pressable>
                ) : null}
              </ScrollView>
            ) : (
              <View style={styles.emptyPhotos}>
                <Camera color={muted} size={25} />
              <Text style={[styles.emptyPhotosTitle, { color: foreground }]}>
                {kind === 'job' ? 'Add Company Logo' : kind === 'service' ? 'Add Photos' : 'Add Photos'}
              </Text>
              <Text style={[styles.helperText, { color: muted }]}>
                {kind === 'job' ? 'Optional · Upload up to 6 photos' : kind === 'service' ? 'Showcase your work · Up to 6 photos' : 'Upload up to 6 photos'}
              </Text>
                <Pressable onPress={() => void choosePhotos()} style={styles.chooseButton}>
                  <Text style={styles.chooseButtonText}>Choose Photos</Text>
                </Pressable>
              </View>
            )}
          </View>

          <Field label={`${titleLabel} *`} value={title} onChangeText={setTitle} placeholder={kind === 'product' ? 'e.g. iPhone 13, Dining table...' : kind === 'job' ? 'e.g. Sales Executive' : 'e.g. AC Repair, Graphic Design...'} dark={dark} />
          {kind === 'job' ? (
            <Field label="Company name *" value={companyName} onChangeText={setCompanyName} placeholder="e.g. ABC Enterprises" dark={dark} />
          ) : null}

          <SelectField
            dark={dark}
            label={kind === 'job' ? 'Job category *' : 'Category *'}
            onSelect={setCategory}
            options={kindOptions}
            placeholder="Select Category"
            value={category}
          />

          {kind === 'product' ? (
            <>
              <View style={styles.fieldGroup}>
                <Text style={[styles.fieldLabel, { color: foreground }]}>Condition *</Text>
                <View style={styles.choiceRow}>
                  {(['new', 'like_new', 'used'] as const).map((value) => (
                    <ChoiceChip
                      key={value}
                      selected={condition === value}
                      label={value === 'like_new' ? 'Like New' : value[0].toUpperCase() + value.slice(1)}
                      dark={dark}
                      onPress={() => setCondition(value)}
                    />
                  ))}
                </View>
              </View>
              <Field label="Price *" value={price} onChangeText={setPrice} placeholder="Enter price" keyboardType="decimal-pad" dark={dark} prefix="₹" />
              <DescriptionField
                dark={dark}
                label="Description *"
                onChangeText={setDescription}
                placeholder="Describe your item in detail..."
                value={description}
              />
              <SelectField
                dark={dark}
                label="Location *"
                location
                onSelect={(place) => {
                  setOtherLocality(place === 'Other locality');
                  setLocality(place === 'Other locality' ? '' : place);
                }}
                options={placeOptions}
                placeholder="Select Location"
                value={otherLocality ? 'Other locality' : locality}
              />
            </>
          ) : null}

          {kind === 'job' ? (
            <>
              <View style={styles.fieldGroup}>
                <Text style={[styles.fieldLabel, { color: foreground }]}>Job type *</Text>
                <View style={styles.chipWrap}>
                  {jobTypes.map((option) => (
                    <ChoiceChip key={option.value} selected={jobType === option.value} label={option.label} dark={dark} onPress={() => setJobType(option.value)} />
                  ))}
                </View>
              </View>
              <Text style={[styles.fieldLabel, { color: foreground }]}>Salary range</Text>
              <View style={styles.amountRow}>
                <Field label="Minimum" value={salaryMin} onChangeText={setSalaryMin} placeholder="15,000" keyboardType="decimal-pad" dark={dark} compact prefix="₹" />
                <Field label="Maximum" value={salaryMax} onChangeText={setSalaryMax} placeholder="25,000" keyboardType="decimal-pad" dark={dark} compact prefix="₹" />
                <Text style={[styles.salaryPeriod, { color: muted }]}>/ month</Text>
              </View>
              <SelectField
                dark={dark}
                label="Location *"
                location
                onSelect={(place) => {
                  setOtherLocality(place === 'Other locality');
                  setLocality(place === 'Other locality' ? '' : place);
                }}
                options={placeOptions}
                placeholder="Select Location"
                value={otherLocality ? 'Other locality' : locality}
              />
              {otherLocality ? (
                <Field label="Enter locality *" value={locality} onChangeText={setLocality} placeholder="Enter locality in Gwalior" dark={dark} />
              ) : null}
              <SelectField
                dark={dark}
                label="Experience required"
                onSelect={setExperience}
                options={['No experience', '0-2 years', '2-5 years', '5+ years', 'Not specified']}
                placeholder="Select Experience"
                value={experience}
              />
              <DescriptionField
                dark={dark}
                label="Job description *"
                onChangeText={setDescription}
                placeholder="Tell us about the job role..."
                value={description}
              />
              <View style={styles.fieldGroup}>
                <Text style={[styles.fieldLabel, { color: foreground }]}>Company profile (optional)</Text>
                <TextInput
                  multiline
                  onChangeText={setCompanyAbout}
                  placeholder="Introduce your business to local applicants..."
                  placeholderTextColor={muted}
                  style={[styles.input, styles.descriptionInput, { backgroundColor: fieldSurface, borderColor: border, color: foreground }]}
                  textAlignVertical="top"
                  value={companyAbout}
                />
              </View>
            </>
          ) : null}

          {kind === 'service' ? (
            <>
              <DescriptionField
                dark={dark}
                label="Description *"
                onChangeText={setDescription}
                placeholder="Describe your service..."
                value={description}
              />
              <Field label="Starting price *" value={price} onChangeText={setPrice} placeholder="e.g. 499" keyboardType="decimal-pad" dark={dark} prefix="₹" />
              <SelectField
                dark={dark}
                label="Service location *"
                location
                onSelect={(place) => {
                  setOtherLocality(place === 'Other locality');
                  setLocality(place === 'Other locality' ? '' : place);
                }}
                options={placeOptions}
                placeholder="Select Location"
                value={otherLocality ? 'Other locality' : locality}
              />
            </>
          ) : null}

          {kind === 'product' && otherLocality ? (
            <Field label="Enter locality *" value={locality} onChangeText={setLocality} placeholder="Enter locality in Gwalior" dark={dark} />
          ) : null}
          {kind === 'service' && otherLocality ? (
            <Field label="Enter locality *" value={locality} onChangeText={setLocality} placeholder="Enter locality in Gwalior" dark={dark} />
          ) : null}

          <Field
            label={kind === 'job' ? 'Employer contact phone (optional)' : 'Contact phone (optional)'}
            value={kind === 'job' ? companyPhone : contactPhone}
            onChangeText={kind === 'job' ? setCompanyPhone : setContactPhone}
            placeholder="Add a number people can reach you at"
            keyboardType="phone-pad"
            dark={dark}
          />
          {error ? <Text accessibilityLiveRegion="polite" style={styles.errorText}>{error}</Text> : null}
          {success ? <Text accessibilityLiveRegion="polite" style={styles.successText}>{success}</Text> : null}
        </ScrollView>
        <View style={[styles.publishFooter, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
          <Pressable
            accessibilityRole="button"
            disabled={saving}
            onPress={() => void publish()}
            style={[styles.submitButton, saving && styles.disabled]}>
            {saving ? <ActivityIndicator color="#17120B" /> : <Check color="#17120B" size={18} />}
            <Text style={styles.submitButtonText}>{saving ? 'Publishing…' : params.id ? 'Save changes' : kind === 'product' ? 'Publish Post' : kind === 'job' ? 'Publish Job' : 'Publish Service'}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
      <FeedBottomNav activeTab="Market" onNotice={() => undefined} />
    </SafeAreaView>
  );
}

function isMarketplaceKind(value: string | undefined): value is MarketplaceKind {
  return value === 'product' || value === 'job' || value === 'service';
}

function Field({
  label,
  value,
  onChangeText,
  placeholder,
  keyboardType = 'default',
  dark,
  compact = false,
  prefix,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  keyboardType?: 'default' | 'decimal-pad' | 'phone-pad';
  dark: boolean;
  compact?: boolean;
  prefix?: string;
}) {
  return (
    <View style={[styles.fieldGroup, compact && styles.compactField]}>
      <Text style={[styles.fieldLabel, { color: dark ? '#F5F5F5' : '#17243A' }]}>{label}</Text>
      {prefix ? (
        <View style={[
          styles.inputWithPrefix,
          {
            backgroundColor: dark ? '#1B1B1B' : '#FFFFFF',
            borderColor: dark ? marketplaceBorder : '#E5EAF2',
          },
        ]}>
          <Text style={[styles.inputPrefix, { color: dark ? '#F5F5F5' : '#17243A' }]}>{prefix}</Text>
          <TextInput
            keyboardType={keyboardType}
            onChangeText={onChangeText}
            placeholder={placeholder}
            placeholderTextColor={dark ? '#858585' : '#8993A2'}
            style={[styles.prefixInput, { color: dark ? '#F5F5F5' : '#17243A' }]}
            value={value}
          />
        </View>
      ) : (
        <TextInput
          keyboardType={keyboardType}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={dark ? '#858585' : '#8993A2'}
          style={[styles.input, { backgroundColor: dark ? '#1B1B1B' : '#FFFFFF', borderColor: dark ? marketplaceBorder : '#E5EAF2', color: dark ? '#F5F5F5' : '#17243A' }]}
          value={value}
        />
      )}
    </View>
  );
}

function DescriptionField({
  label,
  value,
  onChangeText,
  placeholder,
  dark,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  dark: boolean;
}) {
  return (
    <View style={styles.fieldGroup}>
      <Text style={[styles.fieldLabel, { color: dark ? '#F5F5F5' : '#17243A' }]}>{label}</Text>
      <TextInput
        multiline
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={dark ? '#858585' : '#8993A2'}
        style={[styles.input, styles.descriptionInput, { backgroundColor: dark ? '#1B1B1B' : '#FFFFFF', borderColor: dark ? marketplaceBorder : '#E5EAF2', color: dark ? '#F5F5F5' : '#17243A' }]}
        textAlignVertical="top"
        value={value}
      />
    </View>
  );
}

function SelectField({
  label,
  value,
  placeholder,
  options,
  onSelect,
  dark,
  location = false,
}: {
  label: string;
  value: string;
  placeholder: string;
  options: string[];
  onSelect: (value: string) => void;
  dark: boolean;
  location?: boolean;
}) {
  const [visible, setVisible] = useState(false);
  const textColor = dark ? '#F5F5F5' : '#17243A';
  const mutedColor = dark ? '#858585' : '#8993A2';

  return (
    <>
      <View style={styles.fieldGroup}>
        <Text style={[styles.fieldLabel, { color: textColor }]}>{label}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label}, ${value || placeholder}`}
          onPress={() => setVisible(true)}
          style={[
            styles.selectInput,
            {
              backgroundColor: dark ? '#1B1B1B' : '#FFFFFF',
              borderColor: dark ? marketplaceBorder : '#E5EAF2',
            },
          ]}>
          <View style={styles.selectValue}>
            {location ? <MapPin color={mutedColor} size={15} /> : null}
            <Text style={[styles.selectText, { color: value ? textColor : mutedColor }]} numberOfLines={1}>
              {value || placeholder}
            </Text>
          </View>
          <ChevronDown color={mutedColor} size={17} />
        </Pressable>
      </View>
      <Modal
        animationType="slide"
        onRequestClose={() => setVisible(false)}
        transparent
        visible={visible}>
        <View style={styles.optionOverlay}>
          <Pressable onPress={() => setVisible(false)} style={StyleSheet.absoluteFill} />
          <View style={[
            styles.optionSheet,
            {
              backgroundColor: dark ? '#171717' : '#FFFFFF',
              borderColor: dark ? marketplaceBorder : '#E5EAF2',
            },
          ]}>
            <View style={styles.optionHeader}>
              <Text style={[styles.optionTitle, { color: textColor }]}>{label.replace(' *', '')}</Text>
              <Pressable accessibilityLabel="Close options" onPress={() => setVisible(false)} style={styles.optionClose}>
                <X color={textColor} size={19} />
              </Pressable>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {options.map((option) => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityState={{ selected: value === option }}
                  key={option}
                  onPress={() => {
                    onSelect(option);
                    setVisible(false);
                  }}
                  style={[styles.optionRow, { borderBottomColor: dark ? '#2B2B2B' : '#E5EAF2' }]}>
                  <Text style={[styles.optionText, { color: value === option ? marketplaceAccent : textColor }]}>{option}</Text>
                  {value === option ? <Check color={marketplaceAccent} size={17} /> : null}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </>
  );
}

function ChoiceChip({
  selected,
  label,
  dark,
  onPress,
}: {
  selected: boolean;
  label: string;
  dark: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      style={[
        styles.choiceChip,
        { backgroundColor: selected ? marketplaceAccent : dark ? '#1B1B1B' : '#FFFFFF', borderColor: selected ? marketplaceAccent : dark ? marketplaceBorder : '#E5EAF2' },
      ]}>
      <Text style={[styles.choiceChipText, { color: selected ? '#17120B' : dark ? '#D8D8D8' : '#596579' }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  loading: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  topBar: {
    minHeight: 53,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E8EDF4',
  },
  backButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
  },
  pageTitle: {
    fontSize: 17,
    fontWeight: '800',
  },
  pageSubtitle: {
    marginHorizontal: 20,
    marginBottom: 10,
    fontSize: 11,
  },
  kindOptions: {
    gap: 11,
    padding: 18,
  },
  kindCard: {
    minHeight: 82,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 13,
    borderWidth: 1,
    borderRadius: 18,
  },
  kindIcon: {
    width: 46,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 15,
  },
  kindCopy: {
    flex: 1,
    gap: 5,
  },
  kindTitle: {
    fontSize: 14,
    fontWeight: '800',
  },
  kindSubtitle: {
    fontSize: 10,
  },
  kindArrow: {
    color: '#A8A8A8',
    fontSize: 25,
  },
  form: {
    gap: 14,
    paddingHorizontal: 18,
    paddingBottom: 16,
  },
  photoPicker: {
    minHeight: 150,
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 18,
  },
  emptyPhotos: {
    alignItems: 'center',
    gap: 5,
    paddingVertical: 12,
  },
  emptyPhotosTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  helperText: {
    marginTop: 2,
    fontSize: 10,
  },
  chooseButton: {
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 3,
    paddingHorizontal: 16,
    borderRadius: 19,
    backgroundColor: marketplaceAccent,
  },
  chooseButtonText: {
    color: '#17120B',
    fontSize: 11,
    fontWeight: '800',
  },
  photoStrip: {
    gap: 9,
    padding: 10,
  },
  photoThumb: {
    width: 105,
    height: 126,
    overflow: 'hidden',
    position: 'relative',
    borderRadius: 12,
  },
  removePhoto: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 25,
    height: 25,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 13,
    backgroundColor: 'rgba(0,0,0,0.68)',
  },
  addPhotoSmall: {
    width: 76,
    height: 126,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    backgroundColor: 'rgba(246,169,67,0.1)',
  },
  fieldGroup: {
    gap: 7,
  },
  fieldLabel: {
    fontSize: 11,
    fontWeight: '700',
  },
  input: {
    minHeight: 48,
    paddingHorizontal: 14,
    borderWidth: 1,
    borderRadius: 14,
    fontSize: 13,
  },
  descriptionInput: {
    minHeight: 112,
    paddingTop: 13,
  },
  inputWithPrefix: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 14,
  },
  inputPrefix: {
    fontSize: 12,
    fontWeight: '700',
  },
  prefixInput: {
    flex: 1,
    minHeight: 39,
    paddingVertical: 0,
    fontSize: 13,
  },
  selectInput: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 9,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 14,
  },
  selectValue: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  selectText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
  },
  optionOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.65)',
  },
  optionSheet: {
    maxHeight: '70%',
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
  },
  optionHeader: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 5,
  },
  optionTitle: {
    fontSize: 16,
    fontWeight: '800',
  },
  optionClose: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
  },
  optionText: {
    fontSize: 11,
    fontWeight: '600',
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 7,
  },
  choiceRow: {
    flexDirection: 'row',
    gap: 7,
  },
  choiceChip: {
    minHeight: 31,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 11,
    borderWidth: 1,
    borderRadius: 16,
  },
  choiceChipText: {
    fontSize: 9,
    fontWeight: '700',
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 7,
  },
  compactField: {
    flex: 1,
  },
  salaryPeriod: {
    paddingBottom: 12,
    fontSize: 9,
  },
  publishFooter: {
    marginBottom: 76,
    paddingHorizontal: 16,
    paddingTop: 9,
    paddingBottom: 8,
    zIndex: 1,
  },
  errorText: {
    color: '#E25B68',
    fontSize: 10,
    lineHeight: 15,
  },
  successText: {
    color: '#37B980',
    fontSize: 10,
  },
  submitButton: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 3,
    borderRadius: 15,
    backgroundColor: marketplaceAccent,
  },
  submitButtonText: {
    color: '#17120B',
    fontSize: 12,
    fontWeight: '800',
  },
  disabled: {
    opacity: 0.65,
  },
});
