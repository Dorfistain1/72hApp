# Start a local SearXNG for litcrawl (needs Docker Desktop running). Stop: docker rm -f searxng
docker run -d --name searxng -p 127.0.0.1:8080:8080 -v "${PSScriptRoot}\settings.yml:/etc/searxng/settings.yml" searxng/searxng
