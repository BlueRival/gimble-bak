import { z } from 'zod';
import { CustomFieldWrite } from './fields.js';
import { Instant, LocalDate, Money, RecordStatus, RemoteId } from './primitives.js';
import { Address, EmailAddresses, PhoneNumbers, recordMeta } from './shared.js';

function hasFirstOrLastName(person: { readonly firstName?: string; readonly lastName?: string }): boolean {
  return [person.firstName, person.lastName].some((name) => name !== undefined && name.trim() !== '');
}
const nameMessage = 'Give firstName, lastName or both.';

/** A person who signs in to the CRM. `archived` means deactivated. */
export const User = z
  .strictObject({
    ...recordMeta,
    name: z.string().min(1),
    firstName: z.string().exactOptional(),
    lastName: z.string().exactOptional(),
    email: z.string().exactOptional(),
    status: RecordStatus,
    /** An IANA time zone name, such as "Europe/Paris". */
    timeZone: z.string().exactOptional(),
  })
  .readonly();
export type User = z.infer<typeof User>;

const companyDetails = {
  name: z.string().min(1),
  /** The bare host in lower case, with no scheme and no "www.". */
  domain: z.string().exactOptional(),
  website: z.string().exactOptional(),
  /** An option key of the field definition whose `unifiedField` is "industry". */
  industry: z.string().exactOptional(),
  description: z.string().exactOptional(),
  employeeCount: z.number().int().nonnegative().exactOptional(),
  annualRevenue: Money.exactOptional(),
  parentCompanyId: RemoteId.exactOptional(),
  ownerId: RemoteId.exactOptional(),
};

const contactPoints = {
  emails: EmailAddresses,
  phones: PhoneNumbers,
  addresses: z.array(Address).readonly(),
};

const contactPointsWrite = {
  emails: contactPoints.emails.exactOptional(),
  phones: contactPoints.phones.exactOptional(),
  addresses: contactPoints.addresses.exactOptional(),
  customFields: CustomFieldWrite.exactOptional(),
};

export const Company = z
  .strictObject({ ...recordMeta, ...companyDetails, ...contactPoints, status: RecordStatus })
  .readonly();
export type Company = z.infer<typeof Company>;

const companyWrite = z.strictObject({ ...companyDetails, ...contactPointsWrite });
export const CompanyCreate = companyWrite.readonly();
export type CompanyCreate = z.infer<typeof CompanyCreate>;
export const CompanyUpdate = companyWrite.exactPartial().readonly();
export type CompanyUpdate = z.infer<typeof CompanyUpdate>;

const personDetails = {
  firstName: z.string().exactOptional(),
  lastName: z.string().exactOptional(),
  /** The job title. */
  title: z.string().exactOptional(),
  ownerId: RemoteId.exactOptional(),
};

const contactDetails = {
  ...personDetails,
  /** The primary company. */
  companyId: RemoteId.exactOptional(),
  birthday: LocalDate.exactOptional(),
};

export const Contact = z
  .strictObject({
    ...recordMeta,
    /** The full name as the CRM shows it. */
    name: z.string().min(1),
    ...contactDetails,
    ...contactPoints,
    status: RecordStatus,
  })
  .readonly();
export type Contact = z.infer<typeof Contact>;

const contactWrite = z.strictObject({ ...contactDetails, ...contactPointsWrite }).readonly();
export const ContactCreate = contactWrite.refine(hasFirstOrLastName, nameMessage);
export type ContactCreate = z.infer<typeof ContactCreate>;
export const ContactUpdate = contactWrite;
export type ContactUpdate = z.infer<typeof ContactUpdate>;

const leadDetails = {
  ...personDetails,
  /** Free text. A lead is not linked to a company record. */
  companyName: z.string().exactOptional(),
  website: z.string().exactOptional(),
  /** An option key of the field definition whose `unifiedField` is "source". */
  source: z.string().exactOptional(),
  /** An option key of the field definition whose `unifiedField` is "leadStatus". */
  leadStatus: z.string().exactOptional(),
};

export const Lead = z
  .strictObject({
    ...recordMeta,
    /** The full name as the CRM shows it. */
    name: z.string().min(1),
    ...leadDetails,
    ...contactPoints,
    converted: z.boolean(),
    convertedAt: Instant.exactOptional(),
    convertedContactId: RemoteId.exactOptional(),
    convertedCompanyId: RemoteId.exactOptional(),
    convertedDealId: RemoteId.exactOptional(),
    status: RecordStatus,
  })
  .readonly();
export type Lead = z.infer<typeof Lead>;

const leadWrite = z.strictObject({ ...leadDetails, ...contactPointsWrite }).readonly();
export const LeadCreate = leadWrite.refine(hasFirstOrLastName, nameMessage);
export type LeadCreate = z.infer<typeof LeadCreate>;
export const LeadUpdate = leadWrite;
export type LeadUpdate = z.infer<typeof LeadUpdate>;

const createRecord = z.strictObject({ mode: z.literal('create') }).readonly();
const existingRecord = z.strictObject({ mode: z.literal('existing'), id: RemoteId }).readonly();
const noRecord = z.strictObject({ mode: z.literal('none') }).readonly();

/** How to convert a lead. Each target is an existing record or a new one made from the lead. */
export const LeadConvert = z
  .strictObject({
    contact: z.discriminatedUnion('mode', [createRecord, existingRecord]),
    company: z.discriminatedUnion('mode', [createRecord, existingRecord, noRecord]),
    /** Absent means no deal is made. */
    deal: z
      .strictObject({
        name: z.string().min(1),
        pipelineId: RemoteId.exactOptional(),
        stageId: RemoteId.exactOptional(),
        /** Required when `convertRequires` in the capabilities of leads names it. */
        closeDate: LocalDate.exactOptional(),
      })
      .readonly()
      .exactOptional(),
    ownerId: RemoteId.exactOptional(),
  })
  .readonly();
export type LeadConvert = z.infer<typeof LeadConvert>;

export const LeadConvertResult = z
  .strictObject({
    contactId: RemoteId,
    companyId: RemoteId.exactOptional(),
    dealId: RemoteId.exactOptional(),
  })
  .readonly();
export type LeadConvertResult = z.infer<typeof LeadConvertResult>;
