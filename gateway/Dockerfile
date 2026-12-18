# Das Gateway: nginx mit unserer Konfiguration und den Dateien der Seite.
# Der Build-Kontext ist das Projekt-Wurzelverzeichnis (siehe docker-compose.yml),
# weil das Image Dateien aus gateway/ UND aus web-ui/ braucht.
FROM nginx:1.27-alpine

# Unsere Regeln ersetzen die Vorgabe-Konfiguration von nginx.
COPY gateway/nginx.conf /etc/nginx/conf.d/default.conf

# Die Seite. Von hier liefert "location /" aus nginx.conf die Dateien aus.
COPY web-ui/ /usr/share/nginx/html/

# EXPOSE dokumentiert den Port nur. Veröffentlicht wird er in docker-compose.yml.
EXPOSE 80
