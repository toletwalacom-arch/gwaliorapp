import type {
  MarketplaceCondition,
  MarketplaceJobType,
  MarketplaceKind,
  MarketplaceListing,
} from '@/lib/marketplace';

type PreviewSeed = Pick<
  MarketplaceListing,
  | 'kind'
  | 'title'
  | 'category'
  | 'description'
  | 'locality'
  | 'price'
  | 'condition'
  | 'companyName'
  | 'companyAbout'
  | 'jobType'
  | 'salaryMin'
  | 'salaryMax'
  | 'experience'
> & {
  image: string;
};

const photos = {
  phone: 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=700&h=600&fit=crop',
  chair: 'https://images.unsplash.com/photo-1503602642458-232111445657?w=700&h=600&fit=crop',
  bike: 'https://images.unsplash.com/photo-1558981806-ec527fa84c39?w=700&h=600&fit=crop',
  laptop: 'https://images.unsplash.com/photo-1496181133206-80ce9b88a853?w=700&h=600&fit=crop',
  table: 'https://images.unsplash.com/photo-1533090481720-856c6e3c1fdc?w=700&h=600&fit=crop',
  appliance: 'https://images.unsplash.com/photo-1571175443880-49e1d25b2bc5?w=700&h=600&fit=crop',
  sofa: 'https://images.unsplash.com/photo-1555041469-a586c61ea9bc?w=700&h=600&fit=crop',
  cycle: 'https://images.unsplash.com/photo-1485965120184-e220f721d03e?w=700&h=600&fit=crop',
  camera: 'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?w=700&h=600&fit=crop',
  books: 'https://images.unsplash.com/photo-1512820790803-83ca734da794?w=700&h=600&fit=crop',
  office: 'https://images.unsplash.com/photo-1497366754035-f200968a6e72?w=700&h=600&fit=crop',
  school: 'https://images.unsplash.com/photo-1509062522246-3755977927d7?w=700&h=600&fit=crop',
  shop: 'https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=700&h=600&fit=crop',
  service: 'https://images.unsplash.com/photo-1621905251918-48416bd8575a?w=700&h=600&fit=crop',
  cooling: 'https://images.unsplash.com/photo-1621905252507-b35492cc74b4?w=700&h=600&fit=crop',
  pg: 'https://images.unsplash.com/photo-1555854877-bab0e564b8d5?w=700&h=600&fit=crop',
  home: 'https://images.unsplash.com/photo-1600210492486-724fe5c67fb0?w=700&h=600&fit=crop',
  repair: 'https://images.unsplash.com/photo-1581578731548-c64695cc6952?w=700&h=600&fit=crop',
  design: 'https://images.unsplash.com/photo-1497366811353-6870744d04b2?w=700&h=600&fit=crop',
};

function product(
  title: string,
  category: string,
  locality: string,
  price: number,
  condition: MarketplaceCondition,
  image: string,
): PreviewSeed {
  return {
    kind: 'product',
    title,
    category,
    description: `Preview listing for ${title.toLowerCase()}.`,
    locality,
    price,
    condition,
    companyName: null,
    companyAbout: '',
    jobType: null,
    salaryMin: null,
    salaryMax: null,
    experience: '',
    image,
  };
}

function job(
  title: string,
  category: string,
  locality: string,
  minSalary: number,
  maxSalary: number,
  jobType: MarketplaceJobType,
  experience: string,
  image: string,
): PreviewSeed {
  return {
    kind: 'job',
    title,
    category,
    description: `Preview job opening for a ${title.toLowerCase()} in Gwalior.`,
    locality,
    price: null,
    condition: null,
    companyName: 'Sample Local Employer',
    companyAbout: 'Example employer profile shown for preview only.',
    jobType,
    salaryMin: minSalary,
    salaryMax: maxSalary,
    experience,
    image,
  };
}

function service(
  title: string,
  category: string,
  locality: string,
  price: number,
  image: string,
): PreviewSeed {
  return {
    kind: 'service',
    title,
    category,
    description: `Preview service listing for ${title.toLowerCase()} in Gwalior.`,
    locality,
    price,
    condition: null,
    companyName: null,
    companyAbout: '',
    jobType: null,
    salaryMin: null,
    salaryMax: null,
    experience: '',
    image,
  };
}

const productPreviews = [
  product('iPhone 13 · 128 GB', 'Mobiles & Electronics', 'Lashkar', 12000, 'used', photos.phone),
  product('Modern office chair', 'Furniture & Home', 'City Centre', 4500, 'new', photos.chair),
  product('Pulsar 150', 'Cars & Bikes', 'Morar', 65000, 'used', photos.bike),
  product('Dell Inspiron laptop', 'Mobiles & Electronics', 'Thatipur', 32000, 'like_new', photos.laptop),
  product('Solid wood dining table', 'Furniture & Home', 'Phool Bagh', 14500, 'used', photos.table),
  product('Double-door refrigerator', 'Appliances', 'Lashkar', 18500, 'like_new', photos.appliance),
  product('Three-seat sofa set', 'Furniture & Home', 'Morar', 22000, 'used', photos.sofa),
  product('Hybrid city bicycle', 'Sports & Hobbies', 'Thatipur', 7800, 'new', photos.cycle),
  product('43-inch Smart TV', 'Appliances', 'City Centre', 19000, 'like_new', photos.appliance),
  product('Canon DSLR camera', 'Mobiles & Electronics', 'Phool Bagh', 28000, 'used', photos.camera),
  product('Study desk with drawers', 'Furniture & Home', 'Lashkar', 5200, 'new', photos.table),
  product('Four-door wardrobe', 'Furniture & Home', 'Morar', 16000, 'used', photos.home),
  product('Samsung Galaxy A54', 'Mobiles & Electronics', 'Thatipur', 18500, 'like_new', photos.phone),
  product('Convection microwave oven', 'Appliances', 'City Centre', 6900, 'new', photos.appliance),
  product('Personal air cooler', 'Appliances', 'Phool Bagh', 4200, 'used', photos.cooling),
  product('Cricket kit with bat', 'Sports & Hobbies', 'Lashkar', 3500, 'like_new', photos.cycle),
  product('School books collection', 'Books & Education', 'Morar', 1200, 'used', photos.books),
  product('Front-load washing machine', 'Appliances', 'Thatipur', 21000, 'like_new', photos.appliance),
  product('Adjustable laptop stand', 'Mobiles & Electronics', 'City Centre', 950, 'new', photos.laptop),
  product('Compact bedside table', 'Furniture & Home', 'Phool Bagh', 1800, 'new', photos.table),
];

const jobPreviews = [
  job('Sales Executive', 'Full-time jobs', 'Lashkar', 12000, 18000, 'full_time', '0–2 years', photos.office),
  job('Part-time Home Tutor', 'Part-time jobs', 'Thatipur', 8000, 12000, 'part_time', '1+ years', photos.school),
  job('Customer Support Associate', 'Full-time jobs', 'City Centre', 14000, 20000, 'full_time', '0–1 years', photos.office),
  job('Retail Store Assistant', 'Part-time jobs', 'Morar', 9000, 13000, 'part_time', 'Freshers welcome', photos.shop),
  job('Delivery Partner', 'Full-time jobs', 'Phool Bagh', 15000, 22000, 'full_time', 'Any experience', photos.bike),
  job('Junior Accountant', 'Full-time jobs', 'Lashkar', 16000, 24000, 'full_time', '1–3 years', photos.office),
  job('Graphic Design Intern', 'Internships', 'Thatipur', 6000, 10000, 'internship', 'Freshers welcome', photos.design),
  job('Front Desk Executive', 'Full-time jobs', 'City Centre', 13000, 18000, 'full_time', '0–2 years', photos.shop),
  job('Data Entry Operator', 'Part-time jobs', 'Morar', 8000, 12000, 'part_time', 'Basic computer skills', photos.office),
  job('Primary School Teacher', 'Full-time jobs', 'Phool Bagh', 18000, 26000, 'full_time', '2+ years', photos.school),
  job('Social Media Intern', 'Internships', 'Lashkar', 5000, 9000, 'internship', 'Freshers welcome', photos.design),
  job('Junior Web Developer', 'Full-time jobs', 'City Centre', 22000, 35000, 'full_time', '1–2 years', photos.office),
  job('Freelance Content Writer', 'Freelance', 'Thatipur', 10000, 18000, 'freelance', 'Portfolio preferred', photos.design),
  job('Electrician Assistant', 'Full-time jobs', 'Morar', 12000, 17000, 'full_time', '1+ years', photos.service),
  job('HR Coordinator', 'Full-time jobs', 'Phool Bagh', 18000, 26000, 'full_time', '1–3 years', photos.office),
  job('Security Guard', 'Full-time jobs', 'Lashkar', 11000, 15000, 'full_time', 'Any experience', photos.shop),
  job('Freelance Photographer', 'Freelance', 'City Centre', 12000, 25000, 'freelance', 'Portfolio preferred', photos.camera),
  job('Shop Cashier', 'Part-time jobs', 'Morar', 9000, 14000, 'part_time', '0–1 years', photos.shop),
  job('Field Marketing Associate', 'Full-time jobs', 'Thatipur', 15000, 22000, 'full_time', '0–2 years', photos.office),
  job('Remote Customer Care Agent', 'Work from home', 'Phool Bagh', 14000, 21000, 'work_from_home', '0–2 years', photos.office),
];

const servicePreviews = [
  service('Electrician at your doorstep', 'Home Services', 'Thatipur', 300, photos.service),
  service('AC repair and servicing', 'Repair', 'Phool Bagh', 499, photos.cooling),
  service('PG for Boys', 'PG & Accommodation', 'Thatipur', 6000, photos.pg),
  service('Deep home cleaning', 'Home Services', 'Lashkar', 999, photos.home),
  service('Plumbing and leak repair', 'Repair', 'Morar', 350, photos.service),
  service('Interior wall painting', 'Home Services', 'City Centre', 2500, photos.home),
  service('Packers and movers', 'Home Services', 'Phool Bagh', 1800, photos.home),
  service('Maths and science tutoring', 'Tutoring', 'Thatipur', 400, photos.school),
  service('Laptop and computer repair', 'Repair', 'Lashkar', 499, photos.laptop),
  service('At-home beauty services', 'Beauty & Wellness', 'Morar', 699, photos.home),
  service('Event and portrait photography', 'Events', 'City Centre', 2500, photos.camera),
  service('Home-style tiffin service', 'Home Services', 'Phool Bagh', 80, photos.home),
  service('Yoga classes for beginners', 'Beauty & Wellness', 'Thatipur', 500, photos.home),
  service('Two-wheeler mechanic', 'Repair', 'Morar', 250, photos.bike),
  service('Custom furniture carpenter', 'Home Services', 'Lashkar', 500, photos.table),
  service('Logo and graphic design', 'Design & Tech', 'City Centre', 1200, photos.design),
  service('Home pest control', 'Home Services', 'Phool Bagh', 899, photos.service),
  service('Birthday event decoration', 'Events', 'Thatipur', 3500, photos.home),
  service('Wash and fold laundry', 'Home Services', 'Morar', 60, photos.home),
  service('Personal fitness trainer', 'Beauty & Wellness', 'Lashkar', 700, photos.home),
];

function toListing(seed: PreviewSeed, index: number): MarketplaceListing {
  const slug = seed.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const createdAt = new Date(Date.now() - (index + 2) * 60 * 60 * 1000).toISOString();
  const { image, ...listing } = seed;
  return {
    id: `sample-${seed.kind}-${slug}`,
    sellerId: 'sample-seller',
    sellerName: seed.kind === 'job' ? 'Sample local employer' : 'Sample local provider',
    sellerUsername: 'sample-listing',
    sellerAvatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=160&h=160&fit=crop&crop=faces',
    ...listing,
    contactPhone: '',
    photos: [{
      name: `${slug}.jpg`,
      mimeType: 'image/jpeg',
      url: image,
    }],
    status: 'active',
    createdAt,
    updatedAt: createdAt,
  };
}

const productListings = productPreviews.map(toListing);
const jobListings = jobPreviews.map(toListing);
const serviceListings = servicePreviews.map(toListing);
const pgListing = serviceListings.find((listing) => listing.title === 'PG for Boys');

const demoListings = [
  ...productListings.slice(0, 3),
  ...(pgListing ? [pgListing] : []),
  ...productListings.slice(3),
  ...jobListings,
  ...serviceListings.filter((listing) => listing !== pgListing),
];

export function getMarketplaceDemoListings(kind?: MarketplaceKind) {
  return kind
    ? demoListings.filter((listing) => listing.kind === kind)
    : demoListings.slice(0, 20);
}

export function getMarketplaceDemoListing(id: string) {
  return demoListings.find((listing) => listing.id === id) ?? null;
}
