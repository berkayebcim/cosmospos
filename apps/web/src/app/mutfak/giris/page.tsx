import { redirect } from 'next/navigation';

// Staff no longer have a separate login: everyone signs in on /login and the
// account's duty decides the screen. Old links and bookmarks land there.
export default function StaffLoginRedirect(): never {
  redirect('/login');
}
