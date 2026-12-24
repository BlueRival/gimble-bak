## What gimble is for

gimble is for teams whose application talks to their customers' CRM systems. Each customer uses their own CRM, and
the application reads and writes it through one set of TypeScript types, whichever CRM is behind the link.

### One interface

Users, companies, contacts, leads, deals, pipelines, tasks, notes, calls and meetings have one shape for every CRM,
including each customer's custom fields.

### Connectors

Each CRM has its own package, such as `@gimble/hubspot`. The application passes in the connectors it uses, and only
the connector knows that vendor's API.

### What each link supports

A connection lists what its CRM supports. What is listed works, and anything else returns a typed "not supported"
result, so the code never needs to know which CRM it has.

### No data of its own

gimble keeps no database, files or settings. The application stores its connections and passes in what each one
needs.

## Where it stands

The library is on npm. No connector is released yet. Connectors for HubSpot,
Pipedrive, Salesforce, Zoho CRM, Dynamics 365 Sales and Freshsales are in development. An example comes with the first
connector.

[Read the documentation](https://github.com/BlueRival/gimble#readme)
