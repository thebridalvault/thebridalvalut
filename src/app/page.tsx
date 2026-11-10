import { redirect } from 'next/navigation';

// Role-home routing (Admin -> /admin, Staff -> /pos) arrives with NextAuth.
export default function RootPage() {
  redirect('/login');
}
