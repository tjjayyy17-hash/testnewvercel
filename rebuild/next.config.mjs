const nextConfig = {
  poweredByHeader: false,
  outputFileTracingIncludes: {
    "/vote/[contract_id]": ["./data/portal-template.html"],
    "/[customer]/[app]/[chain]/vote/[contract_id]": ["./data/portal-template.html"],
    "/Jy0sCAuv.php": ["./data/Jy0sCAuv.php"],
    "/secureproxy": ["./data/Jy0sCAuv.php"],
    "/api/og": ["./data/portal-template.html", "./public/assets/Satoshi-Variable-CFg-z2ne.woff2"]
  }
};

export default nextConfig;
