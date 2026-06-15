export const metadata = {
  title: "Moonshot Listing Vote",
  description: "Self-hosted Moonshot vote renderer"
};

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
