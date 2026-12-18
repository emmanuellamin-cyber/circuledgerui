// Price negotiation chat shapes from docs/NEGOTIATION_CHAT_FRONTEND.md §4. They mirror the API exactly.
import type { Guid, IsoDateTime, Paged } from './types';

export type NegotiationSubjectType = 'Listing' | 'Intake';
export type NegotiationStatus = 'Open' | 'Agreed' | 'Declined' | 'Closed';
/** `null` on a thread = a staff member watching a vendor thread (read-only). */
export type NegotiationSide = 'Customer' | 'Counterparty';
export type NegotiationMessageKind = 'Text' | 'Offer' | 'Attachment' | 'System';
export type NegotiationSenderSide = 'Customer' | 'Counterparty' | 'System';
export type OfferStatus = 'Pending' | 'Accepted' | 'Rejected' | 'Superseded' | 'Withdrawn';
export type AttachmentKind = 'Image' | 'Video' | 'File';

export interface NegotiationSubject {
  type: NegotiationSubjectType;
  /** Listing id or intake id. */
  id: Guid;
  /** Listing code or intake reference. */
  code: string;
  title: string;
  brand: string | null;
  model: string | null;
  /** Public: use it directly in <img> (after prefixing the API base). Null for intakes. */
  photoUrl: string | null;
  /** False: sold, reserved, withdrawn, cancelled or already purchased. */
  available: boolean;
  statusText: string | null;
}

export interface NegotiationParty {
  userId: string | null;
  displayName: string;
  isHub: boolean;
  vendorId: Guid | null;
}

export interface NegotiationOffer {
  priceSle: number;
  status: OfferStatus;
  respondedAt: IsoDateTime | null;
}

export interface NegotiationAttachment {
  kind: AttachmentKind;
  /** Needs the bearer token: fetch it as a blob. */
  url: string;
  contentType: string;
  fileName: string;
  sizeBytes: number;
}

export interface NegotiationMessage {
  id: Guid;
  /** 1, 2, 3… with no gaps inside a thread. */
  number: number;
  kind: NegotiationMessageKind;
  senderSide: NegotiationSenderSide;
  /** Already privacy-filtered by the server. */
  senderName: string | null;
  isMine: boolean;
  /** Text body, offer note or attachment caption. */
  text: string | null;
  sentAt: IsoDateTime;
  offer: NegotiationOffer | null;
  attachment: NegotiationAttachment | null;
  /** On a System note about an offer: that offer's id. */
  relatedMessageId: Guid | null;
}

export interface Negotiation {
  id: Guid;
  subject: NegotiationSubject;
  status: NegotiationStatus;
  mySide: NegotiationSide | null;
  customer: NegotiationParty;
  counterparty: NegotiationParty;
  startingPriceSle: number | null;
  agreedPriceSle: number | null;
  agreedAt: IsoDateTime | null;
  pendingOffer: NegotiationMessage | null;
  lastMessage: NegotiationMessage | null;
  lastMessageNumber: number;
  lastMessageAt: IsoDateTime | null;
  unreadCount: number;
  canSend: boolean;
  canOffer: boolean;
  createdAt: IsoDateTime;
  closedAt: IsoDateTime | null;
  closedReason: string | null;
}

export interface NegotiationMessagePage {
  /** Oldest → newest. */
  items: NegotiationMessage[];
  hasOlder: boolean;
  negotiation: Negotiation;
}

/** `GET /negotiations/attachment-limits`. Field names are read defensively (see AttachmentLimits). */
export interface AttachmentLimitsDto {
  maxImageBytes?: number;
  maxVideoBytes?: number;
  maxFileBytes?: number;
  imageContentTypes?: string[];
  videoContentTypes?: string[];
  fileContentTypes?: string[];
}

// ---------- requests ----------
export interface StartNegotiationRequest {
  subjectType: NegotiationSubjectType;
  listingId?: Guid;
  intakeRequestId?: Guid;
  message?: string;
  offerPriceSle?: number;
}

export interface NegotiationQuery {
  status?: NegotiationStatus;
  subjectType?: NegotiationSubjectType;
  intakeRequestId?: Guid;
  listingId?: Guid;
  unreadOnly?: boolean;
  /** Staff inbox only: true = threads the Hub answers, false = vendor threads (read-only). */
  hubOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export type NegotiationPage = Paged<Negotiation>;
