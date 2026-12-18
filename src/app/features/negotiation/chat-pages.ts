import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { NegotiationChat } from './negotiation-chat';
import { NegotiationInbox } from './negotiation-inbox';

/** `/chats`: My chats, inside the public shell. */
@Component({
  selector: 'my-chats-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NegotiationInbox],
  template: `<div class="container wrap"><negotiation-inbox mode="mine" /></div>`,
  styles: `
    .wrap {
      padding-block: var(--s-4) var(--s-7);
    }
  `,
})
export class MyChatsPage {}

/** `/chats/:id`: one conversation, inside the public shell. */
@Component({
  selector: 'my-chat-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NegotiationChat],
  template: `<div class="container wrap"><negotiation-chat [id]="id()" backLink="/chats" /></div>`,
  styles: `
    .wrap {
      padding-block: var(--s-3) var(--s-4);
      max-width: 920px;
    }
  `,
})
export class MyChatPage {
  readonly id = input.required<string>();
}
