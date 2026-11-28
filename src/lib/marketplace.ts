import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { supabase } from '@/lib/supabase';

export type MarketplaceKind = 'product' | 'job' | 'service';
export type MarketplaceCondition = 'new' | 'like_new' | 'used';
export type MarketplaceJobType =
  | 'full_time'
  | 'part_time'
  | 'work_from_home'
  | 'internship'
  | 'freelance'
  | 'walk_in'
  | 'government';
export type MarketplaceStatus = 'active' | 'paused' | 'sold' | 'closed';
export type MarketplacePhotoInput = {
  uri: string;
  name: string;
  mimeType: string;
  size?: number;
};
export type MarketplacePhoto = {
  name: string;
  mimeType: string;
  url: string;
};
export type MarketplaceCompanyProfile = {
  id: string;
  ownerId: string;
  name: string;
  about: string;
  locality: string;
  contactPhone: string;
};
export type MarketplaceListing = {
  id: string;
  sellerId: string;
  sellerName: string;
  sellerUsername: string;
  sellerAvatar: string;
  kind: MarketplaceKind;
  title: string;
  category: string;
  description: string;
  locality: string;
  price: number | null;
  condition: MarketplaceCondition | null;
  companyName: string | null;
  companyAbout: string;
  jobType: MarketplaceJobType | null;
  salaryMin: number | null;
  salaryMax: number | null;
  experience: string;
  contactPhone: string;
  photos: MarketplacePhoto[];
  status: MarketplaceStatus;
  createdAt: string;
  updatedAt: string;
};

export type MarketplaceListingInput = {
  kind: MarketplaceKind;
  title: string;
  category: string;
  description: string;
  locality: string;
  price?: number | null;
  condition?: MarketplaceCondition | null;
  companyName?: string;
  companyAbout?: string;
  jobType?: MarketplaceJobType | null;
  salaryMin?: number | null;
  salaryMax?: number | null;
  experience?: string;
  contactPhone?: string;
  photos: MarketplacePhotoInput[];
};

export type MarketplaceApplication = {
  id: string;
  listingId: string;
  applicantId: string;
  applicantName: string;
  applicantUsername: string;
  applicantAvatar: string;
  employerId: string;
  coverNote: string;
  status: 'submitted' | 'shortlisted' | 'declined';
  createdAt: string;
  listingTitle: string;
  listingLocality: string;
};

export type MarketplaceEnquiry = {
  id: string;
  listingId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  senderAvatar: string;
  sellerId: string;
  message: string;
  status: 'new' | 'replied' | 'closed';
  createdAt: string;
  listingTitle: string;
};

export type MarketplaceDashboardStats = {
  activeListings: number;
  totalViews: number;
  enquiriesReceived: number;
  savedListings: number;
  applicationsReceived: number;
};

type StoredPhoto = {
  name: string;
  mimeType: string;
  path: string;
};

type ListingRow = {
  id: string;
  seller_id: string;
  company_profile_id: string | null;
  kind: MarketplaceKind;
  title: string;
  category: string;
  description: string;
  locality: string;
  price: number | string | null;
  condition: MarketplaceCondition | null;
  company_name: string | null;
  job_type: MarketplaceJobType | null;
  salary_min: number | string | null;
  salary_max: number | string | null;
  experience: string | null;
  contact_phone: string | null;
  photos: StoredPhoto[] | null;
  status: MarketplaceStatus;
  created_at: string;
  updated_at: string;
  seller?: {
    full_name: string | null;
    username: string;
    avatar_url: string | null;
  } | {
    full_name: string | null;
    username: string;
    avatar_url: string | null;
  }[] | null;
  company?: {
    name: string;
    about: string;
  } | {
    name: string;
    about: string;
  }[] | null;
};

const defaultAvatar = 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=160&h=160&fit=crop&crop=faces';
const maxPhotoSize = 10 * 1024 * 1024;
const maxPhotos = 6;

function errorMessage(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return 'An unexpected error occurred.';
}

async function requireMarketplaceUser() {
  const { data: { user }, error } = await supabase.auth.getUser();
  if (error) throw new Error(`Could not verify your account: ${errorMessage(error)}`);
  if (!user) throw new Error('Sign in to use the marketplace.');
  return user;
}

function toStoredPhotos(value: unknown): StoredPhoto[] {
  if (!Array.isArray(value)) return [];
  return value.filter((photo): photo is StoredPhoto =>
    typeof photo === 'object'
    && photo !== null
    && 'path' in photo
    && typeof photo.path === 'string'
    && 'name' in photo
    && typeof photo.name === 'string'
    && 'mimeType' in photo
    && typeof photo.mimeType === 'string',
  );
}

function relation<T>(value: T | T[] | null | undefined) {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

async function mapListings(rows: ListingRow[]): Promise<MarketplaceListing[]> {
  const storedPhotos = rows.flatMap((row) => toStoredPhotos(row.photos));
  const paths = [...new Set(storedPhotos.map((photo) => photo.path))];
  const signedUrls = new Map<string, string>();
  if (paths.length) {
    const { data, error } = await supabase.storage
      .from('marketplace-media')
      .createSignedUrls(paths, 60 * 60);
    if (error) throw new Error(`Could not load marketplace photos: ${errorMessage(error)}`);
    for (const item of data ?? []) {
      if (item.error || !item.path || !item.signedUrl) {
        throw new Error(`Could not create a download link for listing photo ${item.path ?? ''}.`);
      }
      signedUrls.set(item.path, item.signedUrl);
    }
  }

  return rows.map((row) => {
    const seller = relation(row.seller);
    const company = relation(row.company);
    return {
      id: row.id,
      sellerId: row.seller_id,
      sellerName: seller?.full_name || seller?.username || 'Gwalior seller',
      sellerUsername: seller?.username || 'user',
      sellerAvatar: seller?.avatar_url || defaultAvatar,
      kind: row.kind,
      title: row.title,
      category: row.category,
      description: row.description,
      locality: row.locality,
      price: row.price === null ? null : Number(row.price),
      condition: row.condition,
      companyName: company?.name || row.company_name,
      companyAbout: company?.about || '',
      jobType: row.job_type,
      salaryMin: row.salary_min === null ? null : Number(row.salary_min),
      salaryMax: row.salary_max === null ? null : Number(row.salary_max),
      experience: row.experience ?? '',
      contactPhone: row.contact_phone ?? '',
      photos: toStoredPhotos(row.photos).flatMap((photo) => {
        const url = signedUrls.get(photo.path);
        return url ? [{ name: photo.name, mimeType: photo.mimeType, url }] : [];
      }),
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  });
}

function listingSelect() {
  return `
    id, seller_id, kind, title, category, description, locality, price, condition,
    company_profile_id, company_name, job_type, salary_min, salary_max, experience, contact_phone,
    photos, status, created_at, updated_at,
    seller:profiles!marketplace_listings_seller_id_fkey(full_name, username, avatar_url),
    company:marketplace_company_profiles!marketplace_listings_company_profile_id_fkey(name, about)
  `;
}

function cleanInput(input: MarketplaceListingInput) {
  const title = input.title.trim();
  const category = input.category.trim();
  const description = input.description.trim();
  const locality = input.locality.trim();
  if (title.length < 2 || title.length > 120) throw new Error('Listing titles must be 2–120 characters.');
  if (category.length < 2 || category.length > 80) throw new Error('Choose a valid category.');
  if (description.length < 10 || description.length > 5000) throw new Error('Descriptions must be 10–5000 characters.');
  if (locality.length < 2 || locality.length > 80) throw new Error('Enter a Gwalior locality.');
  if (input.photos.length > maxPhotos) throw new Error(`Choose no more than ${maxPhotos} photos.`);
  for (const photo of input.photos) {
    if (!photo.mimeType.startsWith('image/')) throw new Error(`${photo.name} is not an image.`);
    if (photo.size !== undefined && photo.size > maxPhotoSize) throw new Error(`${photo.name} exceeds the 10 MB photo limit.`);
  }
  if (input.kind !== 'job' && (!Number.isFinite(input.price) || (input.price ?? -1) < 0)) {
    throw new Error('Enter a valid price.');
  }
  if (input.kind === 'product' && !input.condition) throw new Error('Select the item condition.');
  if (input.kind === 'job') {
    if (!input.companyName?.trim()) throw new Error('Enter the company or employer name.');
    if (!input.jobType) throw new Error('Select the job type.');
    if (
      (input.salaryMin !== undefined && input.salaryMin !== null && (!Number.isFinite(input.salaryMin) || input.salaryMin < 0))
      || (input.salaryMax !== undefined && input.salaryMax !== null && (!Number.isFinite(input.salaryMax) || input.salaryMax < 0))
    ) throw new Error('Enter a valid non-negative salary range.');
    if (input.salaryMin != null && input.salaryMax != null && input.salaryMax < input.salaryMin) {
      throw new Error('Maximum salary must be at least the minimum salary.');
    }
  }

  return {
    kind: input.kind,
    title,
    category,
    description,
    locality,
    price: input.kind === 'job' ? null : input.price ?? null,
    condition: input.kind === 'product' ? input.condition ?? null : null,
    company_name: input.kind === 'job' ? input.companyName?.trim() ?? null : null,
    job_type: input.kind === 'job' ? input.jobType ?? null : null,
    salary_min: input.kind === 'job' ? input.salaryMin ?? null : null,
    salary_max: input.kind === 'job' ? input.salaryMax ?? null : null,
    experience: input.kind === 'job' ? input.experience?.trim() ?? '' : null,
    contact_phone: input.contactPhone?.trim() || null,
  };
}

async function readPhoto(uri: string) {
  if (Platform.OS === 'web' || uri.startsWith('http://') || uri.startsWith('https://')) {
    const response = await fetch(uri);
    if (!response.ok) throw new Error('Could not read one of the selected photos.');
    return response.arrayBuffer();
  }
  return new File(uri).arrayBuffer();
}

async function uploadPhotos(userId: string, listingId: string, photos: MarketplacePhotoInput[]) {
  const uploaded: StoredPhoto[] = [];
  try {
    for (const [index, photo] of photos.entries()) {
      const safeName = photo.name.replace(/[^a-zA-Z0-9._-]/g, '_') || 'photo.jpg';
      const path = `${userId}/${listingId}/${Date.now()}-${index}-${safeName}`;
      const body = await readPhoto(photo.uri);
      const { error } = await supabase.storage
        .from('marketplace-media')
        .upload(path, body, {
          cacheControl: '3600',
          contentType: photo.mimeType,
          upsert: false,
        });
      if (error) throw new Error(`Could not upload ${photo.name}: ${errorMessage(error)}`);
      uploaded.push({ name: photo.name, mimeType: photo.mimeType, path });
    }
    return uploaded;
  } catch (error) {
    if (uploaded.length) {
      const { error: cleanupError } = await supabase.storage
        .from('marketplace-media')
        .remove(uploaded.map((photo) => photo.path));
      if (cleanupError) {
        throw new Error(`${errorMessage(error)} Photo cleanup failed: ${errorMessage(cleanupError)}`);
      }
    }
    throw error;
  }
}

async function removePhotos(photos: StoredPhoto[]) {
  if (!photos.length) return;
  const { error } = await supabase.storage
    .from('marketplace-media')
    .remove(photos.map((photo) => photo.path));
  if (error) throw new Error(`Could not remove listing photos: ${errorMessage(error)}`);
}

export async function fetchMarketplaceListings(options: {
  kind?: MarketplaceKind;
  category?: string;
  locality?: string;
  query?: string;
  savedOnly?: boolean;
  limit?: number;
} = {}): Promise<MarketplaceListing[]> {
  const user = await requireMarketplaceUser();
  let savedIds: string[] | undefined;
  if (options.savedOnly) {
    const { data, error } = await supabase
      .from('marketplace_saved_listings')
      .select('listing_id')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false });
    if (error) throw new Error(`Could not load saved listings: ${errorMessage(error)}`);
    savedIds = (data ?? []).map((row) => row.listing_id);
    if (!savedIds.length) return [];
  }

  let request = supabase
    .from('marketplace_listings')
    .select(listingSelect())
    .eq('status', 'active')
    .order('created_at', { ascending: false })
    .limit(options.limit ?? 60);
  if (options.kind) request = request.eq('kind', options.kind);
  if (options.category) request = request.eq('category', options.category);
  if (options.locality) request = request.eq('locality', options.locality);
  if (options.query?.trim()) {
    const search = options.query.trim().replace(/[%_,]/g, '');
    request = request.or(`title.ilike.%${search}%,description.ilike.%${search}%,category.ilike.%${search}%,locality.ilike.%${search}%`);
  }
  if (savedIds) request = request.in('id', savedIds);
  const { data, error } = await request;
  if (error) throw new Error(`Could not load marketplace listings: ${errorMessage(error)}`);
  return mapListings((data ?? []) as unknown as ListingRow[]);
}

export async function fetchMarketplaceListing(id: string): Promise<MarketplaceListing | null> {
  await requireMarketplaceUser();
  const { data, error } = await supabase
    .from('marketplace_listings')
    .select(listingSelect())
    .eq('id', id)
    .maybeSingle();
  if (error) throw new Error(`Could not load this listing: ${errorMessage(error)}`);
  if (!data) return null;
  const [listing] = await mapListings([data as unknown as ListingRow]);
  return listing ?? null;
}

export async function fetchMyMarketplaceListings(): Promise<MarketplaceListing[]> {
  const user = await requireMarketplaceUser();
  const { data, error } = await supabase
    .from('marketplace_listings')
    .select(listingSelect())
    .eq('seller_id', user.id)
    .order('updated_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(`Could not load your listings: ${errorMessage(error)}`);
  return mapListings((data ?? []) as unknown as ListingRow[]);
}

export async function fetchSavedMarketplaceListingIds() {
  const user = await requireMarketplaceUser();
  const { data, error } = await supabase
    .from('marketplace_saved_listings')
    .select('listing_id')
    .eq('user_id', user.id);
  if (error) throw new Error(`Could not load saved listings: ${errorMessage(error)}`);
  return (data ?? []).map((row) => row.listing_id);
}

export async function setMarketplaceListingSaved(listingId: string, saved: boolean) {
  const user = await requireMarketplaceUser();
  const result = saved
    ? await supabase.from('marketplace_saved_listings').upsert(
        { listing_id: listingId, user_id: user.id },
        { onConflict: 'listing_id,user_id', ignoreDuplicates: true },
      )
    : await supabase
        .from('marketplace_saved_listings')
        .delete()
        .eq('listing_id', listingId)
        .eq('user_id', user.id);
  if (result.error) throw new Error(`Could not update saved listing: ${errorMessage(result.error)}`);
}

export async function recordMarketplaceListingView(listingId: string) {
  await requireMarketplaceUser();
  const { error } = await supabase.rpc('record_marketplace_listing_view', {
    p_listing_id: listingId,
  });
  if (error) throw new Error(`Could not record listing view: ${errorMessage(error)}`);
}

export async function fetchMyMarketplaceCompanyProfile(): Promise<MarketplaceCompanyProfile | null> {
  const user = await requireMarketplaceUser();
  const { data, error } = await supabase
    .from('marketplace_company_profiles')
    .select('id, owner_id, name, about, locality, contact_phone')
    .eq('owner_id', user.id)
    .maybeSingle();
  if (error) throw new Error(`Could not load your company profile: ${errorMessage(error)}`);
  return data ? {
    id: data.id,
    ownerId: data.owner_id,
    name: data.name,
    about: data.about,
    locality: data.locality,
    contactPhone: data.contact_phone ?? '',
  } : null;
}

export async function saveMarketplaceCompanyProfile(input: {
  name: string;
  about: string;
  locality: string;
  contactPhone: string;
}): Promise<MarketplaceCompanyProfile> {
  const user = await requireMarketplaceUser();
  const name = input.name.trim();
  const about = input.about.trim();
  const locality = input.locality.trim();
  if (name.length < 2 || name.length > 120) throw new Error('Company names must be 2–120 characters.');
  if (about.length > 2000) throw new Error('Company descriptions must be no more than 2000 characters.');
  if (locality.length < 2 || locality.length > 80) throw new Error('Enter a Gwalior locality for your company.');
  const { data, error } = await supabase
    .from('marketplace_company_profiles')
    .upsert({
      owner_id: user.id,
      name,
      about,
      locality,
      contact_phone: input.contactPhone.trim() || null,
      updated_at: new Date().toISOString(),
    }, { onConflict: 'owner_id' })
    .select('id, owner_id, name, about, locality, contact_phone')
    .single();
  if (error) throw new Error(`Could not save your company profile: ${errorMessage(error)}`);
  return {
    id: data.id,
    ownerId: data.owner_id,
    name: data.name,
    about: data.about,
    locality: data.locality,
    contactPhone: data.contact_phone ?? '',
  };
}

export async function createMarketplaceListing(input: MarketplaceListingInput) {
  const user = await requireMarketplaceUser();
  const fields = cleanInput(input);
  const company = input.kind === 'job'
    ? await saveMarketplaceCompanyProfile({
        name: input.companyName ?? '',
        about: input.companyAbout ?? '',
        locality: input.locality,
        contactPhone: input.contactPhone ?? '',
      })
    : null;
  const { data, error } = await supabase
    .from('marketplace_listings')
    .insert({
      ...fields,
      seller_id: user.id,
      company_profile_id: company?.id ?? null,
      photos: [],
      status: 'paused',
    })
    .select('id')
    .single();
  if (error) throw new Error(`Could not create listing: ${errorMessage(error)}`);

  try {
    const photos = await uploadPhotos(user.id, data.id, input.photos);
    const { error: updateError } = await supabase
      .from('marketplace_listings')
      .update({ photos, status: 'active' })
      .eq('id', data.id)
      .eq('seller_id', user.id);
    if (updateError) throw new Error(`Could not publish listing photos: ${errorMessage(updateError)}`);
    return data.id as string;
  } catch (error) {
    const { error: deleteError } = await supabase
      .from('marketplace_listings')
      .delete()
      .eq('id', data.id)
      .eq('seller_id', user.id);
    if (deleteError) {
      throw new Error(`${errorMessage(error)} The incomplete listing could not be removed: ${errorMessage(deleteError)}`);
    }
    throw error;
  }
}

export async function updateMarketplaceListing(id: string, input: MarketplaceListingInput) {
  const user = await requireMarketplaceUser();
  const fields = cleanInput(input);
  const company = input.kind === 'job'
    ? await saveMarketplaceCompanyProfile({
        name: input.companyName ?? '',
        about: input.companyAbout ?? '',
        locality: input.locality,
        contactPhone: input.contactPhone ?? '',
      })
    : null;
  const { data: oldRow, error: loadError } = await supabase
    .from('marketplace_listings')
    .select('photos')
    .eq('id', id)
    .eq('seller_id', user.id)
    .single();
  if (loadError) throw new Error(`Could not load listing for editing: ${errorMessage(loadError)}`);
  const previousPhotos = toStoredPhotos(oldRow.photos);
  const nextPhotos = await uploadPhotos(user.id, id, input.photos);
  const { error } = await supabase
    .from('marketplace_listings')
    .update({
      ...fields,
      company_profile_id: company?.id ?? null,
      photos: nextPhotos,
      updated_at: new Date().toISOString(),
    })
    .eq('id', id)
    .eq('seller_id', user.id);
  if (error) {
    await removePhotos(nextPhotos);
    throw new Error(`Could not update listing: ${errorMessage(error)}`);
  }
  await removePhotos(previousPhotos);
}

export async function setMarketplaceListingStatus(id: string, status: MarketplaceStatus) {
  const user = await requireMarketplaceUser();
  const { error } = await supabase
    .from('marketplace_listings')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('seller_id', user.id);
  if (error) throw new Error(`Could not update listing status: ${errorMessage(error)}`);
}

export async function deleteMarketplaceListing(id: string) {
  const user = await requireMarketplaceUser();
  const { data, error: loadError } = await supabase
    .from('marketplace_listings')
    .select('photos')
    .eq('id', id)
    .eq('seller_id', user.id)
    .single();
  if (loadError) throw new Error(`Could not load listing before deleting it: ${errorMessage(loadError)}`);
  const { error } = await supabase
    .from('marketplace_listings')
    .delete()
    .eq('id', id)
    .eq('seller_id', user.id);
  if (error) throw new Error(`Could not delete listing: ${errorMessage(error)}`);
  await removePhotos(toStoredPhotos(data.photos));
}

export async function submitMarketplaceEnquiry(listing: MarketplaceListing, message: string) {
  const user = await requireMarketplaceUser();
  const body = message.trim();
  if (body.length < 1 || body.length > 2000) throw new Error('Messages must be 1–2000 characters.');
  if (listing.sellerId === user.id) throw new Error('You cannot contact yourself about your listing.');
  const { error } = await supabase.rpc('submit_marketplace_enquiry_with_message', {
    p_listing_id: listing.id,
    p_message: body,
  });
  if (error) throw new Error(`Could not send enquiry and inbox message: ${errorMessage(error)}`);
}

export async function submitMarketplaceApplication(listing: MarketplaceListing, coverNote: string) {
  const user = await requireMarketplaceUser();
  const body = coverNote.trim();
  if (listing.kind !== 'job') throw new Error('Applications can only be sent for job listings.');
  if (body.length < 1 || body.length > 2000) throw new Error('Application notes must be 1–2000 characters.');
  if (listing.sellerId === user.id) throw new Error('You cannot apply to your own job.');
  const { error } = await supabase.from('marketplace_applications').insert({
    listing_id: listing.id,
    applicant_id: user.id,
    employer_id: listing.sellerId,
    cover_note: body,
  });
  if (error) {
    if (error.code === '23505') throw new Error('You have already applied to this job.');
    throw new Error(`Could not submit application: ${errorMessage(error)}`);
  }
}

export async function fetchMarketplaceApplications(
  mode: 'received' | 'mine',
): Promise<MarketplaceApplication[]> {
  const user = await requireMarketplaceUser();
  const field = mode === 'received' ? 'employer_id' : 'applicant_id';
  const { data, error } = await supabase
    .from('marketplace_applications')
    .select(`
      id, listing_id, applicant_id, employer_id, cover_note, status, created_at,
      applicant:profiles!marketplace_applications_applicant_id_fkey(full_name, username, avatar_url),
      listing:marketplace_listings!marketplace_applications_listing_id_fkey(title, locality)
    `)
    .eq(field, user.id)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(`Could not load applications: ${errorMessage(error)}`);
  return (data ?? []).map((row) => {
    const applicant = relation(row.applicant);
    const listing = relation(row.listing);
    return {
      id: row.id,
      listingId: row.listing_id,
      applicantId: row.applicant_id,
      applicantName: applicant?.full_name || applicant?.username || 'Applicant',
      applicantUsername: applicant?.username || 'user',
      applicantAvatar: applicant?.avatar_url || defaultAvatar,
      employerId: row.employer_id,
      coverNote: row.cover_note,
      status: row.status,
      createdAt: row.created_at,
      listingTitle: listing?.title || 'Job listing',
      listingLocality: listing?.locality || 'Gwalior',
    };
  });
}

export async function updateMarketplaceApplicationStatus(
  applicationId: string,
  status: 'shortlisted' | 'declined',
) {
  const user = await requireMarketplaceUser();
  const { error } = await supabase
    .from('marketplace_applications')
    .update({ status })
    .eq('id', applicationId)
    .eq('employer_id', user.id);
  if (error) throw new Error(`Could not update application: ${errorMessage(error)}`);
}

export async function fetchMarketplaceEnquiries(): Promise<MarketplaceEnquiry[]> {
  const user = await requireMarketplaceUser();
  const { data, error } = await supabase
    .from('marketplace_enquiries')
    .select(`
      id, listing_id, sender_id, seller_id, message, status, created_at,
      sender:profiles!marketplace_enquiries_sender_id_fkey(full_name, username, avatar_url),
      listing:marketplace_listings!marketplace_enquiries_listing_id_fkey(title)
    `)
    .eq('seller_id', user.id)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw new Error(`Could not load enquiries: ${errorMessage(error)}`);
  return (data ?? []).map((row) => {
    const sender = relation(row.sender);
    const listing = relation(row.listing);
    return {
      id: row.id,
      listingId: row.listing_id,
      senderId: row.sender_id,
      senderName: sender?.full_name || sender?.username || 'Gwalior user',
      senderUsername: sender?.username || 'user',
      senderAvatar: sender?.avatar_url || defaultAvatar,
      sellerId: row.seller_id,
      message: row.message,
      status: row.status,
      createdAt: row.created_at,
      listingTitle: listing?.title || 'Marketplace listing',
    };
  });
}

export async function updateMarketplaceEnquiryStatus(id: string, status: 'replied' | 'closed') {
  const user = await requireMarketplaceUser();
  const { error } = await supabase
    .from('marketplace_enquiries')
    .update({ status })
    .eq('id', id)
    .eq('seller_id', user.id);
  if (error) throw new Error(`Could not update enquiry: ${errorMessage(error)}`);
}

export async function fetchMarketplaceDashboardStats(): Promise<MarketplaceDashboardStats> {
  await requireMarketplaceUser();
  const { data, error } = await supabase.rpc('marketplace_dashboard_stats');
  if (error) throw new Error(`Could not load marketplace dashboard stats: ${errorMessage(error)}`);
  const row = Array.isArray(data) ? data[0] : data;
  return {
    activeListings: Number(row?.active_listings ?? 0),
    totalViews: Number(row?.total_views ?? 0),
    enquiriesReceived: Number(row?.enquiries_received ?? 0),
    savedListings: Number(row?.saved_listings ?? 0),
    applicationsReceived: Number(row?.applications_received ?? 0),
  };
}
