// Draft legal pages. They describe what the software actually does, but need a lawyer's review
// and the company's real details before launch.
import { Link } from 'react-router-dom';
import { Logo } from '../ui';

function Page({ title, sections }) {
  return (
    <div className="mx-auto max-w-3xl p-6 md:py-12">
      <Link to="/"><Logo /></Link>
      <h1 className="mt-10 text-3xl font-semibold">{title}</h1>
      <p className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
        Draft. This must be reviewed by a lawyer and completed with the company name, address and grievance officer before launch.
      </p>
      {sections.map(([heading, text]) => (
        <section key={heading} className="mt-8">
          <h2 className="font-medium">{heading}</h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">{text}</p>
        </section>
      ))}
    </div>
  );
}

const privacy = [
  ['Who we are', 'PGVERSE is software used by paying-guest and hostel operators ("PG owners") to manage their properties. It is offered by Deal Post Private Limited. For the records of a particular stay, the PG owner decides what is collected and why; we process that data on their behalf.'],
  ['What is collected', 'Name, mobile number and email address; room, bed and stay dates; invoices, payment amounts, UPI transaction references and payment screenshots; identity documents a tenant chooses to upload; complaints, requests, messages with PG staff and visitor records.'],
  ['Why it is collected', 'To run the stay: allocate a bed, raise and verify rent payments, issue receipts, handle complaints, verify identity where the PG owner is required to, and keep the records the law requires.'],
  ['Who can see it', 'The PG owner and the staff they authorise, limited by role and by property. A guardian sees dues and notices only if the tenant invites them, and the tenant can withdraw that at any time. Deal Post sees PG business and subscription information, not tenant records. We do not sell personal data.'],
  ['How it is protected', 'Uploaded screenshots and identity documents are encrypted. Passwords are stored as one-way hashes. Staff views of identity documents are recorded in an audit log.'],
  ['How long it is kept', 'For as long as the stay is active and afterwards for as long as accounting, tax or other legal duties require. [Retention periods to be set with legal advice.]'],
  ['Your rights', 'You can ask to see, correct or delete your personal data, and withdraw consent, under the Digital Personal Data Protection Act, 2023. Tenants can raise a data correction or data deletion request from the app. Some records may have to be kept where the law requires it.'],
  ['Contact and grievances', '[Name, email address and postal address of the grievance officer to be added.]'],
];

const terms = [
  ['The service', 'PGVERSE provides software for managing PG and hostel operations and for communication between PG owners, their staff and their tenants. PGVERSE does not own, operate or inspect any accommodation listed on it.'],
  ['Payments', 'PGVERSE is not a payment service and never holds rent or deposit money. Tenants pay the PG owner directly. A payment shows as received only after the PG owner or their staff verifies it. Disputes about money paid to a PG owner are between the tenant and that owner.'],
  ['Online bed holds', 'A hold made on a public listing reserves a bed for up to 24 hours. It is not a confirmed booking until the PG owner confirms it, and the owner may decline it.'],
  ['PG owner responsibilities', 'PG owners are responsible for the accuracy of their listings, for holding any licence or registration their business needs, for handling tenant data lawfully and for refunding deposits they owe.'],
  ['Accounts', 'Keep your password and recovery codes private. Tell your PG owner or us if you think someone else has used your account.'],
  ['Subscriptions', 'PG owners pay a subscription for the service. If it lapses beyond the grace period, their staff accounts become read-only. Records are not deleted because a subscription lapsed. [Pricing, cancellation and refund terms to be added.]'],
  ['Liability and governing law', '[Limitation of liability, jurisdiction and dispute resolution to be drafted by a lawyer.]'],
];

export const Privacy = () => <Page title="Privacy policy" sections={privacy} />;
export const Terms = () => <Page title="Terms of use" sections={terms} />;
