export const metadata = {
  title: 'Task Manager',
  description: 'A demo Next.js app for testing the Code Tracer MCP Server',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
