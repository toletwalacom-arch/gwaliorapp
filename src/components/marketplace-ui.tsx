import { Image as ExpoImage } from 'expo-image';
import { Bookmark, BriefcaseBusiness, Heart, MapPin, Tag, Wrench } from 'lucide-react-native';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { MarketplaceKind, MarketplaceListing, MarketplaceStatus } from '@/lib/marketplace';

export const marketplaceAccent = '#F6A943';
export const marketplaceBackground = '#090909';
export const marketplaceSurface = '#191919';
export const marketplaceBorder = '#2B2B2B';
export const gwaliorLocalities = ['Lashkar', 'Morar', 'Thatipur', 'City Centre', 'Phool Bagh'];

export const productCategories = [
  'Mobiles & Electronics',
  'Furniture & Home',
  'Cars & Bikes',
  'Property & Rentals',
  'Fashion',
  'Books & Education',
  'Appliances',
  'Sports & Hobbies',
  'Other Items',
];

export const jobCategories = [
  'Full-time jobs',
  'Part-time jobs',
  'Work from home',
  'Government jobs',
  'Internships',
  'Freelance',
  'Walk-in interviews',
];

export const serviceCategories = [
  'Home Services',
  'Repair',
  'Tutoring',
  'Design & Tech',
  'Beauty & Wellness',
  'Events',
  'Other Services',
];

export function formatMarketplacePrice(price: number | null) {
  if (price === null) return 'Contact for price';
  return `₹${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(price)}`;
}

export function formatMarketplaceJobType(value: string | null) {
  if (!value) return '';
  return value.split('_').map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');
}

export function formatMarketplaceStatus(status: MarketplaceStatus) {
  return {
    active: 'Active',
    paused: 'Paused',
    sold: 'Sold',
    closed: 'Closed',
  }[status];
}

type MarketplaceListingCardProps = {
  listing: MarketplaceListing;
  dark: boolean;
  saved?: boolean;
  onPress: () => void;
  onSave?: () => void;
  compact?: boolean;
  variant?: 'default' | 'trending';
  sample?: boolean;
};

export function MarketplaceListingCard({
  listing,
  dark,
  saved,
  onPress,
  onSave,
  compact = false,
  variant = 'default',
  sample = false,
}: MarketplaceListingCardProps) {
  const textColor = dark ? '#F5F5F5' : '#17243A';
  const mutedColor = dark ? '#A3A3A3' : '#77849A';
  const surfaceColor = dark ? '#191919' : '#FFFFFF';
  const image = listing.photos[0]?.url;
  const Icon = listing.kind === 'job'
    ? BriefcaseBusiness
    : listing.kind === 'service' ? Wrench : Tag;
  const SaveIcon = variant === 'trending' ? Heart : Bookmark;
  const price = listing.kind === 'job'
    ? formatSalary(listing.salaryMin, listing.salaryMax)
    : formatMarketplacePrice(listing.price);

  return (
    <View style={[
      styles.card,
      compact && styles.compactCard,
      variant === 'trending' && styles.trendingCard,
      { backgroundColor: surfaceColor, borderColor: dark ? marketplaceBorder : '#E5EAF2' },
    ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${listing.title}, ${price}`}
        onPress={onPress}
        style={({ pressed }) => [
          styles.cardContent,
          compact && styles.compactContent,
          pressed && styles.pressed,
        ]}>
        <View style={[
          styles.cardImageWrap,
          compact && styles.compactImageWrap,
          listing.kind === 'job' && styles.jobImageWrap,
          variant === 'trending' && styles.trendingImageWrap,
        ]}>
          {image ? (
            <ExpoImage
              source={{ uri: image }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              cachePolicy="memory-disk"
            />
          ) : (
            <View style={[styles.imagePlaceholder, { backgroundColor: dark ? '#24201A' : '#F3F4F7' }]}>
              <Icon color={dark ? marketplaceAccent : '#8290A5'} size={30} strokeWidth={1.6} />
            </View>
          )}
          {sample ? (
            <View style={styles.sampleBadge}>
              <Text style={styles.sampleBadgeText}>SAMPLE</Text>
            </View>
          ) : null}
          {listing.condition ? (
            <View style={[
              styles.conditionPill,
              variant === 'trending' && styles.trendingConditionPill,
              listing.condition === 'used' && styles.usedConditionPill,
              listing.condition === 'new' && styles.newConditionPill,
              listing.condition === 'like_new' && styles.likeNewConditionPill,
            ]}>
              <Text style={styles.conditionText}>{formatCondition(listing.condition)}</Text>
            </View>
          ) : null}
        </View>
        <View style={styles.cardCopy}>
          {listing.kind === 'job' ? (
            <Text numberOfLines={1} style={[styles.companyName, { color: mutedColor }]}>
              {listing.companyName || listing.sellerName}
            </Text>
          ) : null}
          <Text
            numberOfLines={compact ? 1 : 2}
            style={[
              styles.cardTitle,
              variant === 'trending' && styles.trendingTitle,
              { color: textColor },
            ]}>
            {listing.title}
          </Text>
          <Text
            numberOfLines={1}
            style={[
              styles.cardPrice,
              variant === 'trending' && styles.trendingPrice,
              variant === 'trending' && { color: dark ? '#FFC777' : '#A86111' },
            ]}>
            {price}
          </Text>
          <View style={styles.cardMeta}>
            <MapPin color={mutedColor} size={11} />
            <Text numberOfLines={1} style={[styles.cardMetaText, { color: mutedColor }]}>
              {listing.locality}
            </Text>
            {!compact && variant !== 'trending' ? (
              <Text style={[styles.cardMetaText, { color: mutedColor }]}>· {formatPostedDate(listing.createdAt)}</Text>
            ) : null}
          </View>
        </View>
      </Pressable>
      {onSave ? (
        <Pressable
          accessibilityLabel={saved ? 'Remove from saved listings' : 'Save listing'}
          accessibilityRole="button"
          onPress={onSave}
          style={[
            styles.saveButton,
            variant === 'trending' && styles.trendingSaveButton,
            compact && styles.compactSaveButton,
          ]}>
          <SaveIcon
            color={saved ? marketplaceAccent : variant === 'trending' ? '#555555' : '#FFFFFF'}
            fill={saved ? marketplaceAccent : 'transparent'}
            size={15}
          />
        </Pressable>
      ) : null}
    </View>
  );
}

export function MarketplaceSectionHeading({
  title,
  action,
  actionColor,
  dark,
  onAction,
}: {
  title: string;
  action?: string;
  actionColor?: string;
  dark: boolean;
  onAction?: () => void;
}) {
  return (
    <View style={styles.sectionHeading}>
      <Text style={[styles.sectionTitle, { color: dark ? '#F5F5F5' : '#17243A' }]}>{title}</Text>
      {action && onAction ? (
        <Pressable accessibilityRole="button" onPress={onAction}>
          <Text style={[styles.sectionAction, actionColor ? { color: actionColor } : null]}>{action}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

export function MarketplaceKindLabel({ kind }: { kind: MarketplaceKind }) {
  const Icon = kind === 'job' ? BriefcaseBusiness : kind === 'service' ? Wrench : Tag;
  return <Icon color={marketplaceAccent} size={16} />;
}

function formatSalary(min: number | null, max: number | null) {
  if (min === null && max === null) return 'Salary not specified';
  const minimum = min === null ? '' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(min);
  const maximum = max === null ? '' : new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(max);
  if (minimum && maximum) return `₹${minimum}–₹${maximum}/month`;
  return `₹${minimum || maximum}/month`;
}

function formatCondition(condition: NonNullable<MarketplaceListing['condition']>) {
  return condition === 'like_new' ? 'Like New' : condition[0].toUpperCase() + condition.slice(1);
}

function formatPostedDate(value: string) {
  const hours = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 3_600_000));
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

const styles = StyleSheet.create({
  card: {
    flex: 1,
    minWidth: 0,
    overflow: 'hidden',
    borderWidth: 1,
    borderRadius: 16,
  },
  trendingCard: {
    flexGrow: 0,
    flexShrink: 0,
    flexBasis: '48%',
    width: '48%',
    borderWidth: 1,
    borderRadius: 20,
    shadowColor: '#14213D',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.07,
    shadowRadius: 12,
    elevation: 2,
  },
  compactCard: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 9,
  },
  cardContent: {
    flex: 1,
    minWidth: 0,
  },
  compactContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  cardImageWrap: {
    height: 148,
    overflow: 'hidden',
    position: 'relative',
  },
  trendingImageWrap: {
    height: 176,
  },
  compactImageWrap: {
    width: 88,
    height: 84,
    flexShrink: 0,
    borderRadius: 11,
  },
  jobImageWrap: {
    height: 90,
  },
  imagePlaceholder: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  conditionPill: {
    position: 'absolute',
    bottom: 8,
    right: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: 'rgba(0,0,0,0.68)',
  },
  sampleBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 7,
    paddingVertical: 4,
    borderRadius: 9,
    backgroundColor: 'rgba(0,0,0,0.68)',
  },
  sampleBadgeText: {
    color: '#FFFFFF',
    fontSize: 8,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  trendingConditionPill: {
    right: undefined,
    left: 8,
  },
  usedConditionPill: {
    backgroundColor: '#15539A',
  },
  newConditionPill: {
    backgroundColor: '#238656',
  },
  likeNewConditionPill: {
    backgroundColor: '#8F6421',
  },
  conditionText: {
    color: '#FFFFFF',
    fontSize: 9,
    fontWeight: '700',
  },
  saveButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
    backgroundColor: 'rgba(0,0,0,0.48)',
  },
  compactSaveButton: {
    top: 17,
    right: 17,
  },
  trendingSaveButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.96)',
    shadowColor: '#152238',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 5,
    elevation: 2,
  },
  cardCopy: {
    flex: 1,
    minWidth: 0,
    gap: 6,
    padding: 12,
  },
  companyName: {
    fontSize: 9,
    fontWeight: '600',
  },
  cardTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  trendingTitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  cardPrice: {
    color: marketplaceAccent,
    fontSize: 12,
    fontWeight: '800',
  },
  trendingPrice: {
    fontSize: 14,
  },
  cardMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minWidth: 0,
  },
  cardMetaText: {
    flexShrink: 1,
    fontSize: 10,
  },
  sectionHeading: {
    minHeight: 32,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  sectionAction: {
    color: marketplaceAccent,
    fontSize: 12,
    fontWeight: '700',
  },
  pressed: {
    opacity: 0.85,
  },
});
