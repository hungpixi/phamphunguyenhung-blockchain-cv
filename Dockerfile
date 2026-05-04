FROM nginx:1.27-alpine

COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html /usr/share/nginx/html/index.html
COPY cv_blockchain.pdf /usr/share/nginx/html/cv_blockchain.pdf

EXPOSE 80
