# @gimble/freshsales

The Freshsales connector for Gimble. Gimble puts one interface in front of many CRM systems; this package is the only
code that knows the API of Freshsales, the CRM of Freshworks.

## Status

In development and not published. It is built from the vendor's documentation, and will be published once it passes the
connector checks against a Freshsales test account. The live test is not written yet.

## Sign-in

- Each user has one API key. In Freshsales, click your profile picture, then Profile Settings, then the API Settings tab.
- Setup asks for the key and for the bundle alias shown below it, such as `example.myfreshworks.com`.
- There is no application to register, and the connector takes no required option.

## Request limits

The connector paces requests to the limits of the Free and Growth plans: 400 in a minute and 1,000 in an hour for each
account. The Pro plan allows 2,000 in an hour and the Enterprise plan 5,000; pass those in `limitsOverride` to use them.

## Objects

- Users: list only, with their names. A user the API does not list cannot be read.
- Companies (accounts): list, get, create, update, delete, and search by exact name.
  - The industry is the id of a choice, whose name is in the field definitions.
  - The number of employees is a range in Freshsales, so it is in `customFields` and not in `employeeCount`.
- Contacts: the same operations, with search by exact email or name. A last name is required. A contact has one work and
  one mobile number, and one address. Its company is its primary account; its other accounts are kept and not read.
- Leads: none. In Freshsales, a lead is a contact in an early lifecycle stage.
- Deals: list, get, create, update, delete, and search by exact name. An amount and a company are required.
- Pipelines: list and get, read only. A stage that closes a deal is won or lost by the word Won or Lost in its name,
  since the API has nothing else to tell them apart. When a closing stage has neither, reading the pipelines, or a deal
  closed in it, returns `response_invalid`.
- Tasks: list, get, create, update and delete. A subject, a due time, an owner and one link are required.
- Meetings (appointments): the same operations. The owner is the user who made the meeting and cannot be set. Attendees
  are contacts or users, and are set when the meeting is created.
- Notes: create, update and delete. The API cannot read a note, so its link is not returned.
- Tasks, meetings and notes link to one contact, company or deal.
- Every other field, standard or custom, is in `customFields`. The standard ones are read only. The value of a custom
  choice is its text. A lookup can be written when it points to a contact, a company, a deal or a user.
- Lists come 25 records at a time. A listed record that lacks some of its fields is read again on its own, one request
  for each.
- Companies, contacts and deals are listed through the view of all records. The API has no filter by time of change:
  `modifiedSince` reads those three newest first until it meets an older record, and reads all tasks and meetings.
- Deleted records are not listed. A deleted company, contact or deal can be restored in Freshsales.
- Settings: the currency, when the account has only one.

## Errors

Accounts made before 17 August 2018 answer invalid input with the status for a failure of the server, so this package
returns `unavailable` for it.

## Not yet checked against a Freshsales account

These are inferred from the documentation, or are not stated in it, and wait for the live tests:

- Which view holds all records, and that a page holds 25. For deals it is the view named Recent Deals, which the
  documentation uses to fetch all deals.
- How the contacts of a deal are named in an answer.
- The names of the stages that win and lose a deal, in accounts that changed them.
- That an empty value clears a field.
- That a custom choice is kept as its text, and several choices as one text with semicolons.
- How the email addresses of a contact are changed, and that the accounts sent for a contact replace the ones it has.
- That the end date of an all-day appointment is its last day.
- That the filters for open and completed tasks and appointments together give all of them.
- The names in the answers that list users and currencies.
- Whether the limits count for an account or for a user.
- How a duplicate is reported.
- Accounts on the older `freshsales.io` addresses. Setup refuses those now.

Home page: https://bluerival.com/oss/gimble/freshsales
