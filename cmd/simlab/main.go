// Command simlab runs the simulated OpenAEV and FortiSIEM APIs used by the
// CyclOps local lab (see lab/README.md). It binds both services to loopback by
// default and keeps all state in memory.
package main

import (
	"context"
	"errors"
	"flag"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/soow-sigma/cyclops/internal/simlab"
)

func main() {
	openaevAddr := flag.String("openaev-addr", "127.0.0.1:18080", "address for the simulated OpenAEV API")
	siemAddr := flag.String("siem-addr", "127.0.0.1:18081", "address for the simulated FortiSIEM API")
	token := flag.String("token", simlab.DefaultOpenAEVToken, "Bearer token accepted by simulated OpenAEV")
	siemUser := flag.String("siem-user", simlab.DefaultSIEMUser, "basic-auth user accepted by simulated FortiSIEM")
	siemPass := flag.String("siem-password", simlab.DefaultSIEMPassword, "basic-auth password accepted by simulated FortiSIEM")
	delay := flag.Duration("delay", 750*time.Millisecond, "time between launch and completion of an atomic testing")
	commandContract := flag.String("command-contract-id", simlab.DefaultCommandContractID, "UUID of the parametrized command contract")
	noNoise := flag.Bool("no-noise", false, "do not seed ambient pre-campaign events")
	flag.Parse()

	cfg := simlab.DefaultConfig()
	cfg.OpenAEVToken = *token
	cfg.SIEMUser = *siemUser
	cfg.SIEMPassword = *siemPass
	cfg.CommandContractID = *commandContract
	cfg.CompletionDelay = *delay
	cfg.SeedAmbientNoise = !*noNoise
	lab := simlab.New(cfg)

	oaevSrv := &http.Server{Addr: *openaevAddr, Handler: lab.OpenAEVHandler(), ReadHeaderTimeout: 5 * time.Second}
	siemSrv := &http.Server{Addr: *siemAddr, Handler: lab.SIEMHandler(), ReadHeaderTimeout: 5 * time.Second}

	errCh := make(chan error, 2)
	go serve("openaev", oaevSrv, errCh)
	go serve("siem", siemSrv, errCh)
	log.Printf("simlab: OpenAEV simulator on http://%s (token: %s)", *openaevAddr, *token)
	log.Printf("simlab: FortiSIEM simulator on http://%s (basic auth: %s/%s)", *siemAddr, *siemUser, *siemPass)
	log.Printf("simlab: state endpoint http://%s/__lab/state", *openaevAddr)

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt, syscall.SIGTERM)
	select {
	case s := <-sig:
		log.Printf("simlab: received %s, shutting down", s)
	case err := <-errCh:
		log.Printf("simlab: listener error: %v", err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = oaevSrv.Shutdown(ctx)
	_ = siemSrv.Shutdown(ctx)
}

func serve(name string, srv *http.Server, errCh chan<- error) {
	if err := srv.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
		errCh <- err
	}
}
