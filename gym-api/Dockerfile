# The API as a container image, for Azure Container Apps (hosting guide). CI builds it on each merge
# to main that changes gym-api/; to try it locally: docker build -t gym-api gym-api
# shortcut: every build compiles all the crates (a few minutes); cache them (cargo-chef) if deploys get slow
FROM rust:1-slim-trixie AS build
WORKDIR /src
COPY . .
RUN cargo build --release --locked

FROM debian:trixie-slim
# Links the image on GitHub to its repository, so CI's token can keep pushing to it
LABEL org.opencontainers.image.source=https://github.com/jetthomas/BarMetric
# Root certificates: the API checks Azure SQL's, Stripe's and the mail server's against them
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=build /src/target/release/gym-api /usr/local/bin/gym-api
# Not root, so a hole in the API doesn't own the container
USER nobody
# Every address, not 127.0.0.1: Azure's health check comes from outside the container. Nothing else
# can reach it (the app takes no traffic from the internet); visitors come through cloudflared beside it
ENV BIND_ADDR=0.0.0.0:5080
EXPOSE 5080
CMD ["gym-api"]
