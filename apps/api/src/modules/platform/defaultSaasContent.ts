export interface SaasHomeCmsContent {
  hero: {
    badge: string;
    headline: string;
    description: string;
    primaryCtaLabel: string;
    secondaryCtaLabel: string;
    tertiaryCtaLabel: string;
    stats: Array<{ label: string; value: string }>;
  };
  banners: Array<{
    id: string;
    title: string;
    subtitle: string;
    badge: string;
    isPublished: boolean;
  }>;
  about: {
    title: string;
    subtitle: string;
    body: string;
    highlights: string[];
  };
  features: Array<{
    id: string;
    title: string;
    description: string;
    category: string;
  }>;
  howItWorks: Array<{
    step: string;
    title: string;
    description: string;
  }>;
  screenshots: Array<{
    id: string;
    title: string;
    caption: string;
    moduleKey: 'dashboard' | 'floorplan' | 'website' | 'whatsapp' | 'analytics';
  }>;
  websiteShowcase: {
    title: string;
    description: string;
    bullets: string[];
  };
  whatsappAutomation: {
    title: string;
    description: string;
    highlights: string[];
  };
  analyticsSection: {
    title: string;
    description: string;
    metrics: Array<{ label: string; detail: string }>;
  };
  offers: Array<{
    id: string;
    badge: string;
    title: string;
    description: string;
    isPublished: boolean;
  }>;
  testimonials: Array<{
    id: string;
    author: string;
    libraryName: string;
    city: string;
    quote: string;
    rating: number;
  }>;
  faqs: Array<{
    id: string;
    question: string;
    answer: string;
  }>;
  contact: {
    heading: string;
    subheading: string;
    supportEmail: string;
    salesPhone: string;
    officeAddress: string;
    hours: string;
  };
  footer: {
    brandSummary: string;
    copyrightText: string;
  };
}

export const DEFAULT_SAAS_HOME_CONTENT: SaasHomeCmsContent = {
  hero: {
    badge: 'Multi-Tenant Study Library Management Platform',
    headline: 'Run Your Library Smarter with LibraryPilot',
    description:
      'Manage Seats, Students, Fees, Attendance and Your Own Library Website – All From One Powerful Platform.',
    primaryCtaLabel: 'Explore Features',
    secondaryCtaLabel: 'View Live Demo',
    tertiaryCtaLabel: 'Contact Sales',
    stats: [
      { label: 'Active Study Libraries', value: '180+' },
      { label: 'Daily Shift Bookings', value: '45,000+' },
      { label: 'Automated Fee Alerts', value: '99.4%' },
      { label: 'Zero Double Bookings', value: 'PostgreSQL Lock' },
    ],
  },
  banners: [
    {
      id: 'b-launch',
      badge: 'LAUNCH OFFER',
      title: 'Free Custom Subdomain & SSL Website Setup on Growth & Enterprise Plans',
      subtitle: 'Go live at yourlibrary.library.masterdesk.in or connect your own custom domain.',
      isPublished: true,
    },
  ],
  about: {
    title: 'Engineered Exclusively for Modern Study Libraries & Reading Rooms',
    subtitle: 'Built for single-branch founders and multi-floor reading hall operators',
    body: 'LibraryPilot replaces spreadsheets, manual registers, and disconnected billing tools with one unified SaaS platform. Every study library receives its own isolated workspace, custom-branded login portal, interactive 2D floor plan designer, automated GST fee receipts, and public marketing microsite.',
    highlights: [
      'True multi-tenant database isolation with PostgreSQL Row-Level Security',
      'Flexible Morning, Afternoon, Evening, Full-Day & Custom Overnight shifts',
      'Instant student admission, KYC storage, attendance & PDF fee receipts',
      'Dedicated public website with live seat availability on subdomain or custom domain',
    ],
  },
  features: [
    {
      id: 'f-floorplan',
      category: 'Operations',
      title: 'Interactive 2D Visual Floor Plan Studio',
      description:
        'Design multi-floor reading halls with 23 architectural objects, sequential numeric seats, drag-and-drop grid snapping, and real-time color-coded occupancy.',
    },
    {
      id: 'f-shifts',
      category: 'Occupancy',
      title: 'Dynamic Multi-Shift Seat Allocation',
      description:
        'Support overlapping shifts (Morning, Afternoon, Evening, Full-Day, Overnight) with database-enforced conflict prevention so no seat is ever double-booked.',
    },
    {
      id: 'f-students',
      category: 'Admissions',
      title: 'Student Directory, Admissions & Attendance',
      description:
        'Track aspirant profiles, target exams, emergency contacts, photo uploads, daily shift check-in/check-out, and monthly attendance percentages.',
    },
    {
      id: 'f-billing',
      category: 'Finance',
      title: 'Invoices, Partial Payments & PDF Receipts',
      description:
        'Generate sequential invoices and branded printable receipts with security deposit tracking, late fees, expense registers, and P&L statements.',
    },
    {
      id: 'f-whatsapp',
      category: 'Communication',
      title: 'Meta WhatsApp Cloud API Automation',
      description:
        'Trigger idempotent due-date fee reminders, payment confirmations, and seat expiry alerts with real-time webhook delivery and read receipts.',
    },
    {
      id: 'f-website',
      category: 'Growth',
      title: 'White-Label Library Website & Custom Domains',
      description:
        'Each library launches its own SEO-optimized microsite showing real-time open seats, fee plans, photo gallery, offers, and verified custom domain HTTPS.',
    },
  ],
  howItWorks: [
    {
      step: '01',
      title: 'Launch Your Library Workspace',
      description:
        'Get provisioned with your dedicated subdomain (e.g., apex.library.masterdesk.in) and activate your owner account via secure email link.',
    },
    {
      step: '02',
      title: 'Build Floor Plans & Shifts',
      description:
        'Place bookable seats, cabins, desks, and amenities visually, then define Morning, Afternoon, Evening, or Full-Day shifts and fee structures.',
    },
    {
      step: '03',
      title: 'Admit Students & Automate Collections',
      description:
        'Assign seats in one click, issue GST-ready PDF receipts, track attendance, and let WhatsApp reminders follow up on upcoming renewals.',
    },
    {
      step: '04',
      title: 'Publish Your Public Website',
      description:
        'Customize sliders, facilities, offers, gallery photos, and connect your custom domain so local aspirants see live available seats 24/7.',
    },
  ],
  screenshots: [
    {
      id: 's-dashboard',
      title: 'Owner Operations & Revenue Dashboard',
      caption: 'Live KPIs for active students, shift-wise utilization, today’s collections, pending dues, and quick actions.',
      moduleKey: 'dashboard',
    },
    {
      id: 's-floorplan',
      title: 'Visual Konva Floor Plan Builder',
      caption: 'Multi-floor interactive seat grid with live green/red shift indicators and instant booking drawer.',
      moduleKey: 'floorplan',
    },
    {
      id: 's-website',
      title: 'White-Label Library Website Builder',
      caption: 'Live preview microsite with hero slider, open seat counters, offers, gallery, and Google Maps.',
      moduleKey: 'website',
    },
    {
      id: 's-whatsapp',
      title: 'WhatsApp Cloud API & Receipt Engine',
      caption: 'One-click bulk reminders, Meta webhook delivery status, and instant printable PDF fee receipts.',
      moduleKey: 'whatsapp',
    },
  ],
  websiteShowcase: {
    title: 'Your Own Branded Library Website — Ready in Minutes',
    description:
      'Stop paying agencies or sharing static PDF brochures. LibraryPilot gives every library a dynamic public website powered directly by your live seat inventory.',
    bullets: [
      'Automatic subdomain at {slug}.library.masterdesk.in + DNS-verified custom domains',
      'Live shift-wise open seat count pulled directly from your floor plan',
      'Self-managed Hero Slider, Photo Gallery, Announcements, Offers, Testimonials & FAQs',
      'Direct WhatsApp enquiry button & Google Maps location pin',
    ],
  },
  whatsappAutomation: {
    title: 'Automated WhatsApp Fee Reminders & Payment Receipts',
    description:
      'Reduce overdue dues by up to 68% with official Meta WhatsApp Cloud API integration built directly into your billing ledger.',
    highlights: [
      'Idempotent reminder queueing prevents duplicate spam to students',
      'Real-time SENT, DELIVERED, READ, and FAILED delivery status logs',
      'Automated PDF fee receipt generation on every cash, UPI, or card payment',
    ],
  },
  analyticsSection: {
    title: 'Deep Operational & Financial Analytics',
    description:
      'Track net surplus (collections minus rent, electricity, Wi-Fi expenses), shift utilization bottlenecks, and pending dues aging.',
    metrics: [
      { label: 'Shift Occupancy Heat', detail: 'Compare Morning, Afternoon, Evening & Full-Day fill rates' },
      { label: 'Collections vs Expenses P&L', detail: 'Monthly net surplus across Cash, UPI, Card & Bank transfers' },
      { label: 'Overdue & Renewal Alerts', detail: 'Proactive expiry tracking before seats go vacant' },
    ],
  },
  offers: [
    {
      id: 'off-1',
      badge: 'ANNUAL SAVING',
      title: 'Save 2 Months Free on Yearly Library Subscriptions',
      description: 'Upgrade any Starter, Growth, or Enterprise library plan to annual billing and unlock onboarding priority.',
      isPublished: true,
    },
  ],
  testimonials: [
    {
      id: 't-1',
      author: 'Rajeshwar Sharma',
      libraryName: 'Apex Study Library',
      city: 'Jaipur',
      quote:
        'Switching 160 seats across 3 shifts onto LibraryPilot eliminated our double-booking headaches on day one. Our website now brings walk-in admissions every week.',
      rating: 5,
    },
    {
      id: 't-2',
      author: 'Priya Nair',
      libraryName: 'Bright Reading Hall',
      city: 'Pune',
      quote:
        'WhatsApp fee reminders and instant PDF receipts saved our front-desk team 2 hours every evening. Parents and aspirants trust our professional setup.',
      rating: 5,
    },
    {
      id: 't-3',
      author: 'Amit Kulkarni',
      libraryName: 'Success Point Library',
      city: 'Indore',
      quote:
        'Connecting our own custom domain took 5 minutes after DNS verification. Having live seat counts on our website doubled our weekend enquiries.',
      rating: 5,
    },
  ],
  faqs: [
    {
      id: 'faq-1',
      question: 'Does each library get its own isolated database access and login domain?',
      answer:
        'Yes. Every library runs under PostgreSQL Row-Level Security (RLS) isolation and logs in through its own branded subdomain (e.g., apex.library.masterdesk.in/login) or verified custom domain with mandatory Email OTP.',
    },
    {
      id: 'faq-2',
      question: 'Can we handle Morning, Afternoon, Evening, Full-Day, and custom overnight shifts?',
      answer:
        'Yes. Each library defines its own shift timings and composite Full-Day overlap rules. Our database unique constraints guarantee a seat cannot be double-booked across overlapping shifts.',
    },
    {
      id: 'faq-3',
      question: 'Can I connect my own domain name like www.mylibrary.com?',
      answer:
        'Yes. Growth and Enterprise plans include DNS-verified custom domain support so both your public library website and your branded owner login work seamlessly on your own domain.',
    },
    {
      id: 'faq-4',
      question: 'How does Email OTP security protect my library account?',
      answer:
        'Every login verifies your password and immediately emails a single-use 6-digit verification code (5-minute validity, max 5 attempts, 60-second resend cooldown) strictly to your registered email address.',
    },
  ],
  contact: {
    heading: 'Ready to Digitize Your Study Library?',
    subheading:
      'Submit your library details below for a live walkthrough, custom domain setup assistance, and instant workspace provisioning.',
    supportEmail: 'support@library.masterdesk.in',
    salesPhone: '+91 98765 43210',
    officeAddress: 'Master Desk Cloud Systems, Sector 62, Noida, Uttar Pradesh',
    hours: 'Mon – Sat, 9:00 AM – 8:00 PM IST',
  },
  footer: {
    brandSummary:
      'LibraryPilot is the complete multi-tenant SaaS operating system for modern study libraries, reading halls, and co-study spaces.',
    copyrightText: 'LibraryPilot by Master Desk. All rights reserved.',
  },
};
