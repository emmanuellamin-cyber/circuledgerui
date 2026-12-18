import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { GlassCard } from '../../shared/ui';

/** Date of the current terms; update it whenever the text below changes. */
export const TERMS_VERSION = '2026-12-11';

@Component({
  selector: 'terms-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, GlassCard],
  template: `
    <section class="container wrap">
      <glass-card variant="strong" padding="lg" class="card">
        <p class="eyebrow">Legal</p>
        <h1>Terms and conditions</h1>
        <p class="subtle small">Last updated {{ version }}</p>

        <div class="body">
          <p>
            These terms cover your use of CircuLedger, the web app and USSD service of the Smart
            Youth Mobile Circularity Hub ("the Hub"). By creating an account you agree to them.
          </p>

          <h2>1. Your account</h2>
          <p>
            Give accurate details and keep your password private. You are responsible for what is
            done with your account. Sellers must use the phone number they dial the USSD code from.
          </p>

          <h2>2. Selling a phone</h2>
          <p>
            You must own any phone you sell to the Hub, or have the owner's permission. The Hub
            inspects every device and may change or withdraw a price quote after inspection.
            Payouts are made through our mobile-money partner; the Hub does not pay in cash.
          </p>

          <h2>3. Your data on devices</h2>
          <p>
            Back up anything you want to keep before handing in a phone. The Hub wipes every device
            and issues a data-erasure certificate you can check at
            <a routerLink="/verify">Verify a certificate</a>. The Hub is not responsible for data
            you did not back up.
          </p>

          <h2>4. Buying from the marketplace</h2>
          <p>
            Refurbished phones and parts are sold as described on their listing, including their
            grade and any warranty. Orders can be cancelled before they are dispatched.
          </p>

          <h2>5. Personal information</h2>
          <p>
            We use your name, email, phone number and optional gender to run your account, pay you,
            deliver orders and report on the pilot's impact (for example, women's inclusion). Reports
            use totals only; we do not sell your personal information.
          </p>

          <h2>6. Acceptable use</h2>
          <p>
            Do not sell stolen devices, give false information, or try to interfere with the
            service. The Hub may suspend accounts that break these terms.
          </p>

          <h2>7. Changes</h2>
          <p>
            We may update these terms. The date at the top shows the latest version; continuing to
            use CircuLedger after a change means you accept it.
          </p>
        </div>

        <p class="foot muted"><a routerLink="/register">Back to create an account</a></p>
      </glass-card>
    </section>
  `,
  styles: `
    .wrap {
      display: grid;
      justify-items: center;
      padding-block: clamp(24px, 6vw, 72px);
    }
    .card {
      width: 100%;
      max-width: 760px;
    }
    .eyebrow {
      font-size: var(--fs-xs);
      font-weight: 600;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: var(--accent-ink);
    }
    .small {
      font-size: var(--fs-xs);
    }
    .body {
      display: grid;
      gap: var(--s-3);
      margin-top: var(--s-5);
      line-height: 1.6;
    }
    .body h2 {
      font-size: var(--fs-md, 1.05rem);
      margin-top: var(--s-3);
    }
    .foot {
      margin-top: var(--s-6, 32px);
      font-size: var(--fs-sm);
    }
  `,
})
export class TermsPage {
  protected readonly version = TERMS_VERSION;
}
