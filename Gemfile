source "https://rubygems.org"

# GitHub Pages includes CommonMarker, which requires Ruby < 4. On Ruby 4
# use the same Jekyll series and just the plugins enabled in _config.yml.
if RUBY_VERSION.start_with?("4.")
  gem "jekyll", "~> 3.10.0"
  gem "jekyll-redirect-from", "~> 0.17.0"
  gem "kramdown", "~> 2.4.0"
  gem "kramdown-parser-gfm"
  gem "liquid", "~> 4.0.4"
else
  # Keep the Pages plugin set stable between clean contributor installs.
  gem "github-pages", "233", group: :jekyll_plugins
end

# SafeYAML and Liquid still require these libraries, now bundled separately.
gem "base64"
gem "bigdecimal"
