import { useCallback, useState } from 'react';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StatusBar, StyleSheet, Text, View } from 'react-native';
import { Image as ExpoImage } from 'expo-image';
import { ArrowLeft, BriefcaseBusiness, MessageCircle, UserRound } from 'lucide-react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FeedBottomNav } from '@/components/feed-bottom-nav';
import { marketplaceAccent, marketplaceBackground, marketplaceBorder, marketplaceSurface } from '@/components/marketplace-ui';
import { useAppColorScheme } from '@/hooks/app-theme';
import { useMarketplaceCreateSheet } from '@/components/marketplace-create-sheet';
import {
  fetchMarketplaceApplications,
  fetchMarketplaceEnquiries,
  updateMarketplaceApplicationStatus,
  updateMarketplaceEnquiryStatus,
  type MarketplaceApplication,
  type MarketplaceEnquiry,
} from '@/lib/marketplace';

type ActivityMode = 'received' | 'mine' | 'enquiries';

function isActivityMode(mode: string | undefined): mode is ActivityMode {
  return mode === 'received' || mode === 'mine' || mode === 'enquiries';
}

export default function MarketplaceActivityScreen() {
  const params = useLocalSearchParams<{ mode?: string }>();
  const router = useRouter();
  const { openCreateSheet } = useMarketplaceCreateSheet();
  const dark = useAppColorScheme() === 'dark';
  const mode = isActivityMode(params.mode) ? params.mode : 'received';
  const [applications, setApplications] = useState<MarketplaceApplication[]>([]);
  const [enquiries, setEnquiries] = useState<MarketplaceEnquiry[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === 'enquiries') {
        setEnquiries(await fetchMarketplaceEnquiries());
      } else {
        setApplications(await fetchMarketplaceApplications(mode));
      }
      setError('');
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Could not load Marketplace activity.');
    } finally {
      setLoading(false);
    }
  }, [mode]);

  useFocusEffect(useCallback(() => {
    void load();
  }, [load]));

  function showNotice(message: string) {
    setNotice(message);
    setTimeout(() => setNotice(''), 2400);
  }

  async function updateApplication(item: MarketplaceApplication, status: 'shortlisted' | 'declined') {
    setBusyId(item.id);
    try {
      await updateMarketplaceApplicationStatus(item.id, status);
      setApplications((current) => current.map((application) =>
        application.id === item.id ? { ...application, status } : application,
      ));
    } catch (updateError) {
      showNotice(updateError instanceof Error ? updateError.message : 'Could not update this application.');
    } finally {
      setBusyId('');
    }
  }

  async function contactApplicant(item: MarketplaceApplication) {
    try {
      await updateMarketplaceApplicationStatus(item.id, 'shortlisted');
      router.push({ pathname: '/inbox', params: { handle: item.applicantUsername } });
    } catch (contactError) {
      showNotice(contactError instanceof Error ? contactError.message : 'Could not contact applicant.');
    }
  }

  async function openEnquiry(item: MarketplaceEnquiry) {
    setBusyId(item.id);
    try {
      if (item.status === 'new') await updateMarketplaceEnquiryStatus(item.id, 'replied');
      router.push({ pathname: '/inbox', params: { handle: item.senderUsername } });
    } catch (openError) {
      showNotice(openError instanceof Error ? openError.message : 'Could not open this enquiry.');
    } finally {
      setBusyId('');
    }
  }

  const titles: Record<ActivityMode, string> = {
    received: 'Job applicants',
    mine: 'My applications',
    enquiries: 'Enquiries received',
  };
  const foreground = dark ? '#F5F5F5' : '#17243A';
  const muted = dark ? '#A3A3A3' : '#77849A';
  const surface = dark ? marketplaceSurface : '#FFFFFF';
  const border = dark ? marketplaceBorder : '#E5EAF2';
  const isEmpty = mode === 'enquiries' ? enquiries.length === 0 : applications.length === 0;

  return (
    <SafeAreaView edges={['top', 'bottom']} style={[styles.safeArea, { backgroundColor: dark ? marketplaceBackground : '#F6F8FC' }]}>
      <StatusBar barStyle={dark ? 'light-content' : 'dark-content'} />
      <View style={styles.header}>
        <Pressable accessibilityLabel="Back to dashboard" onPress={() => router.back()} style={styles.backButton}>
          <ArrowLeft color={foreground} size={19} />
        </Pressable>
        <Text style={[styles.title, { color: foreground }]}>{titles[mode]}</Text>
      </View>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {loading ? (
          <View style={styles.empty}><ActivityIndicator color={marketplaceAccent} /></View>
        ) : error ? (
          <View style={styles.empty}>
            <Text style={[styles.message, { color: muted }]}>{error}</Text>
            <Pressable onPress={() => void load()} style={styles.primaryButton}><Text style={styles.primaryText}>Try again</Text></Pressable>
          </View>
        ) : isEmpty ? (
          <View style={styles.empty}>
            {mode === 'enquiries' ? <MessageCircle color={marketplaceAccent} size={27} /> : <BriefcaseBusiness color={marketplaceAccent} size={27} />}
            <Text style={[styles.emptyTitle, { color: foreground }]}>
              {mode === 'mine' ? 'No applications yet' : mode === 'enquiries' ? 'No enquiries yet' : 'No applicants yet'}
            </Text>
            <Text style={[styles.message, { color: muted }]}>
              {mode === 'mine' ? 'Apply to a local job and track your application here.' : 'Activity related to your listings will appear here.'}
            </Text>
            {mode === 'mine' ? (
              <Pressable onPress={() => router.replace('/marketplace?kind=job')} style={styles.primaryButton}>
                <Text style={styles.primaryText}>Browse jobs</Text>
              </Pressable>
            ) : null}
          </View>
        ) : mode === 'enquiries' ? (
          <View style={styles.list}>
            {enquiries.map((item) => (
              <View key={item.id} style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
                <View style={styles.personRow}>
                  <ExpoImage source={{ uri: item.senderAvatar }} style={styles.avatar} contentFit="cover" />
                  <View style={styles.copy}>
                    <Text style={[styles.personName, { color: foreground }]}>{item.senderName}</Text>
                    <Text style={styles.meta}>@{item.senderUsername} · {formatDate(item.createdAt)}</Text>
                  </View>
                  <Text style={[styles.status, item.status === 'new' && styles.statusNew]}>{item.status}</Text>
                </View>
                <Text style={styles.listingRef}>About: {item.listingTitle}</Text>
                <Text style={[styles.body, { color: foreground }]}>{item.message}</Text>
                <Pressable
                  disabled={busyId === item.id}
                  onPress={() => void openEnquiry(item)}
                  style={[styles.primaryButton, busyId === item.id && styles.busy]}>
                  <MessageCircle color="#17120B" size={15} />
                  <Text style={styles.primaryText}>Reply in Inbox</Text>
                </Pressable>
              </View>
            ))}
          </View>
        ) : (
          <View style={styles.list}>
            {applications.map((item) => (
              <View key={item.id} style={[styles.card, { backgroundColor: surface, borderColor: border }]}>
                <View style={styles.personRow}>
                  {mode === 'received' ? (
                    <ExpoImage source={{ uri: item.applicantAvatar }} style={styles.avatar} contentFit="cover" />
                  ) : <View style={[styles.avatarFallback, { backgroundColor: dark ? '#24201A' : '#F3F4F7' }]}><UserRound color={marketplaceAccent} size={19} /></View>}
                  <View style={styles.copy}>
                    <Text style={[styles.personName, { color: foreground }]}>{mode === 'received' ? item.applicantName : item.listingTitle}</Text>
                    <Text style={styles.meta}>{mode === 'received' ? `@${item.applicantUsername}` : item.listingLocality}</Text>
                  </View>
                  <Text style={[styles.status, item.status === 'shortlisted' && styles.statusSelected]}>{formatApplicationStatus(item.status)}</Text>
                </View>
                <Text style={styles.listingRef}>{mode === 'received' ? `Applied for: ${item.listingTitle}` : `${item.listingTitle} · ${item.listingLocality}`}</Text>
                <Text style={[styles.body, { color: foreground }]}>{item.coverNote}</Text>
                <Text style={styles.meta}>{formatDate(item.createdAt)}</Text>
                {mode === 'received' ? (
                  <View style={styles.actionRow}>
                    <Pressable
                      disabled={busyId === item.id}
                      onPress={() => void updateApplication(item, 'declined')}
                      style={[styles.secondaryButton, { borderColor: border }, busyId === item.id && styles.busy]}>
                      <Text style={[styles.secondaryText, { color: muted }]}>Decline</Text>
                    </Pressable>
                    <Pressable
                      disabled={busyId === item.id}
                      onPress={() => void contactApplicant(item)}
                      style={[styles.primaryButton, styles.flexButton, busyId === item.id && styles.busy]}>
                      <MessageCircle color="#17120B" size={15} />
                      <Text style={styles.primaryText}>Shortlist & contact</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        )}
      </ScrollView>
      {notice ? <View style={styles.notice}><Text style={styles.noticeText}>{notice}</Text></View> : null}
      <FeedBottomNav
        activeTab="Market"
        onCreate={openCreateSheet}
        onNotice={() => undefined}
      />
    </SafeAreaView>
  );
}

function formatApplicationStatus(status: MarketplaceApplication['status']) {
  return status === 'submitted' ? 'Submitted' : status === 'shortlisted' ? 'Shortlisted' : 'Declined';
}

function formatDate(value: string) {
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
  },
  header: {
    minHeight: 55,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 15,
  },
  backButton: {
    width: 38,
    height: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 19,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
  },
  content: {
    padding: 15,
    paddingBottom: 115,
  },
  list: {
    gap: 10,
  },
  card: {
    gap: 9,
    padding: 12,
    borderWidth: 1,
    borderRadius: 16,
  },
  personRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
  },
  avatarFallback: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
  },
  copy: {
    flex: 1,
    gap: 3,
  },
  personName: {
    fontSize: 11,
    fontWeight: '800',
  },
  meta: {
    color: '#969696',
    fontSize: 9,
  },
  status: {
    color: '#9B9B9B',
    fontSize: 9,
    fontWeight: '700',
  },
  statusNew: {
    color: marketplaceAccent,
  },
  statusSelected: {
    color: '#36B77C',
  },
  listingRef: {
    color: marketplaceAccent,
    fontSize: 9,
    fontWeight: '700',
  },
  body: {
    fontSize: 10,
    lineHeight: 15,
  },
  primaryButton: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
    borderRadius: 13,
    backgroundColor: marketplaceAccent,
  },
  primaryText: {
    color: '#17120B',
    fontSize: 9,
    fontWeight: '800',
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 2,
  },
  secondaryButton: {
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderWidth: 1,
    borderRadius: 13,
  },
  secondaryText: {
    fontSize: 9,
    fontWeight: '700',
  },
  flexButton: {
    flex: 1,
  },
  busy: {
    opacity: 0.6,
  },
  empty: {
    minHeight: 320,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 22,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  message: {
    fontSize: 10,
    lineHeight: 15,
    textAlign: 'center',
  },
  notice: {
    position: 'absolute',
    bottom: 88,
    alignSelf: 'center',
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 18,
    backgroundColor: '#292929',
  },
  noticeText: {
    color: '#FFFFFF',
    fontSize: 10,
  },
});
