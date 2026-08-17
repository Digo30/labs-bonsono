export interface InstagramAccount {
  id: string;
  name: string;
  username: string;
  profilePictureUrl?: string;
  accessToken: string;
  pageAccessToken?: string;
  instagramBusinessId: string;
  facebookPageId?: string;
}

export interface PostData {
  caption: string;
  mediaUrl: string;
  coverUrl?: string; // Optional cover image for videos
  carouselUrls?: string[]; // Multiple URLs for carousel
  mediaType: 'IMAGE' | 'VIDEO' | 'REELS' | 'STORY' | 'CAROUSEL';
  shareToFacebook: boolean;
  scheduledAt?: string; // ISO string
}

export interface User {
  email: string;
  isAuthenticated: boolean;
}

export interface MetricValue {
  value: number;
  end_time: string;
}

export interface Metric {
  name: string;
  period: string;
  values: MetricValue[];
  title?: string;
  description?: string;
  id: string;
}

export interface DemographicValue {
  [key: string]: number;
}

export interface PostMetric {
  id: string;
  caption?: string;
  media_type: string;
  media_url?: string;
  thumbnail_url?: string;
  timestamp: string;
  permalink: string;
  is_story?: boolean;
  has_insights?: boolean;
  insight_error?: string;
  insights?: {
    reach?: number;
    views?: number;
    likes?: number;
    comments?: number;
    shares?: number;
    replies?: number;
    saved?: number;
    total_interactions?: number;
    data?: Metric[]; // Legacy or for account-level
  };
}
