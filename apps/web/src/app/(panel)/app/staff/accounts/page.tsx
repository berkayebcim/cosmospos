import { redirect } from 'next/navigation';

/** Staff cards and sign-in accounts now live on one screen. */
export default function AccountsRedirect() {
  redirect('/app/staff');
}
